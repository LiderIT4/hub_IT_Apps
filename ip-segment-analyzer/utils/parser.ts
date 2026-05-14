
import { ParseResult, IpSegment, HostRecord } from '../types';

export const parseConfFile = (content: string): ParseResult => {
  const lines = content.split('\n');
  const segments: IpSegment[] = [];
  // We will collect raw records first, then consolidate them by IP
  const rawHosts: HostRecord[] = [];
  
  // Set to track occupied IPs
  const occupiedIps = new Set<string>();
  const foundSubnets: { id: string; name: string }[] = [];

  // Regex definitions
  const subnetRegex = /subnet\s+(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/;
  const fixedAddressRegex = /fixed-address\s+(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/;
  const commentLineRegex = /^\s*#/;
  
  // Regex for host extraction (Pass 4)
  const hostNameRegex = /host\s+([A-Za-z0-9_-]+)/;
  const macRegex = /hardware\s+ethernet\s+([0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5})/;

  // PASS 1: Identify Occupied IPs (Global scan)
  // Logic: An IP is occupied if it appears in a fixed-address line that is NOT commented out.
  for (const line of lines) {
    // Check if line has fixed-address and is NOT a comment line
    if (fixedAddressRegex.test(line) && !commentLineRegex.test(line)) {
        const match = line.match(fixedAddressRegex);
        if (match) {
            occupiedIps.add(match[1]);
        }
    }
  }

  // PASS 2: Detect Subnets and find their Names (Backtracking strategy)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    // Check if this line defines a subnet
    const subnetMatch = line.match(subnetRegex);
    if (subnetMatch) {
      const subnetIp = subnetMatch[1];
      let name = `Segmento ${subnetIp}`; // Default name per Rule 5

      // Rule 3: Search backwards for the first non-empty line
      for (let j = i - 1; j >= 0; j--) {
        const prevLine = lines[j].trim();
        
        if (prevLine.length === 0) continue; // Skip empty lines

        // If that line starts with "#", it is the header
        if (prevLine.startsWith('#')) {
            // Rule 4: Cleaning the name
            // 1. Remove leading # and whitespace
            let cleanName = prevLine.replace(/^[\s#]+/, '');
            
            // 2. Remove decorative arrows (->>, ->, >>)
            cleanName = cleanName.replace(/^(?:->>|->|>>)\s*/, '');
            
            // 3. Remove trailing # and whitespace
            cleanName = cleanName.replace(/[\s#]+$/, '');
            
            // 4. Trim final result
            cleanName = cleanName.trim();

            if (cleanName.length > 0) {
                name = cleanName;
            }
        }
        // If the first non-empty line found is NOT a comment (e.g. a closing brace '}' or code), 
        // we stop looking and stick to the default name.
        break;
      }

      foundSubnets.push({
        id: subnetIp,
        name: name
      });
    }
  }

  // PASS 3: Generate Free IPs for each Subnet
  foundSubnets.forEach(subnet => {
    const freeIps: string[] = [];
    const subnetParts = subnet.id.split('.'); // e.g., ["172", "16", "11", "0"]
    
    // Construct the prefix: 172.16.11
    const prefix = `${subnetParts[0]}.${subnetParts[1]}.${subnetParts[2]}`;

    // Generate IPs from .2 to .254
    for (let i = 2; i <= 254; i++) {
        const potentialIp = `${prefix}.${i}`;
        
        // If it is NOT in the occupied set, it is FREE
        if (!occupiedIps.has(potentialIp)) {
            freeIps.push(potentialIp);
        }
    }

    segments.push({
        segmentId: subnet.id,
        name: subnet.name,
        ips: freeIps,
        count: freeIps.length
    });
  });

  // PASS 4: Extract All Hosts (Active & Commented) and link to Segment
  let currentSegmentName = "Desconocido";

  // Create a map for quick subnet name lookup by ID if needed
  const subnetMap = new Map(foundSubnets.map(s => [s.id, s.name]));

  for (const line of lines) {
      // Update current scope context if we hit a subnet line
      const subnetMatch = line.match(subnetRegex);
      if (subnetMatch) {
          const id = subnetMatch[1];
          if (subnetMap.has(id)) {
              currentSegmentName = subnetMap.get(id) || "Desconocido";
          }
      }

      // Check if line contains host info (IP, MAC, or Hostname)
      const hasIp = fixedAddressRegex.test(line);
      const hasMac = macRegex.test(line);
      const hasHost = hostNameRegex.test(line);

      if (hasIp || hasMac || hasHost) {
          const isCommented = commentLineRegex.test(line);
          
          const ipMatch = line.match(fixedAddressRegex);
          const macMatch = line.match(macRegex);
          const hostMatch = line.match(hostNameRegex);

          rawHosts.push({
              hostName: hostMatch ? hostMatch[1] : 'N/A',
              ip: ipMatch ? ipMatch[1] : 'N/A',
              mac: macMatch ? macMatch[1] : 'N/A',
              segmentName: currentSegmentName,
              status: isCommented ? 'commented' : 'active',
              rawLine: line.trim(),
              historicalNames: []
          });
      }
  }

  // POST-PROCESSING: Consolidate by IP
  // Goal: 1 IP = 1 HostRecord. Prioritize Active. Collect Commented names as History.
  const consolidatedHosts = new Map<string, HostRecord>();

  rawHosts.forEach(record => {
      // If regex failed to catch an IP, we skip aggregation or store as unique key if needed.
      // Assuming IP is the unique key for this view.
      if (record.ip === 'N/A') return;

      if (!consolidatedHosts.has(record.ip)) {
          consolidatedHosts.set(record.ip, { ...record });
      } else {
          const current = consolidatedHosts.get(record.ip)!;
          
          // Logic: Active trumps Commented
          if (record.status === 'active' && current.status === 'commented') {
              // New record is Active, Current was Commented.
              // Replace Current with New. Save Current's name to New's history.
              record.historicalNames = current.historicalNames || [];
              if (current.hostName && current.hostName !== 'N/A') {
                  record.historicalNames.push(current.hostName);
              }
              // Also keep any history the commented one might have already collected (though unlikely in this loop order)
              consolidatedHosts.set(record.ip, record);
          } 
          else if (record.status === 'commented') {
              // New record is Commented. 
              // Regardless if Current is Active or Commented, we just add New Name to history.
              // We do NOT overwrite the main record (unless current was also commented, but we prefer the first one found or keep structure).
              // If Current is Commented and New is Commented, we technically have two commented lines. 
              // We just pile the names into the existing record.
              if (record.hostName && record.hostName !== 'N/A') {
                  current.historicalNames = current.historicalNames || [];
                  // Avoid duplicates
                  if (!current.historicalNames.includes(record.hostName)) {
                      current.historicalNames.push(record.hostName);
                  }
              }
          }
          else if (record.status === 'active' && current.status === 'active') {
             // Collision: Two active records for same IP.
             // This is usually a config error. We treat the latest as valid? 
             // Or keep the first. Let's keep the new one to reflect "later in file overrides".
             record.historicalNames = current.historicalNames || [];
             if (current.hostName && current.hostName !== 'N/A') {
                 record.historicalNames.push(current.hostName);
             }
             consolidatedHosts.set(record.ip, record);
          }
      }
  });

  const allHosts = Array.from(consolidatedHosts.values());
  const totalFree = segments.reduce((acc, seg) => acc + seg.count, 0);

  return {
    segments,
    totalFree,
    totalSegments: segments.length,
    allHosts
  };
};