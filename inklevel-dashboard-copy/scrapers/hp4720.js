// scrapers/hp4720.js – Scraper para DeskJet Ink Advantage Ultra 4720 (v2 - Proporción por Cartuchos)

const snmp = require('net-snmp');

async function getSNMPData(ip, send) {
  return new Promise((resolve) => {
    if (!ip) return resolve(null);
    
    // OIDs: Total Páginas, Contador Cartuchos Negros, Contador Cartuchos Color
    const oids = [
      "1.3.6.1.2.1.43.10.2.1.4.1.1",               // Total Pages
      "1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.10.1.1.25.1", // Negros usados (histórico)
      "1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.10.1.1.25.2", // Color usados (histórico)
    ];

    const session = snmp.createSession(ip, "public", { timeout: 4000, retries: 1 });
    let isClosed = false;

    const safeClose = () => {
      if (!isClosed) {
        isClosed = true;
        try { session.close(); } catch (e) {}
      }
    };

    session.get(oids, (error, varbinds) => {
      if (error) { 
        safeClose(); 
        resolve(null); 
      }
      else {
        const results = [];
        let total = 0, blackC = 0, colorC = 0;

        if (!snmp.isVarbindError(varbinds[0])) total = parseInt(varbinds[0].value, 10);
        if (!snmp.isVarbindError(varbinds[1])) blackC = parseInt(varbinds[1].value, 10);
        if (!snmp.isVarbindError(varbinds[2])) colorC = parseInt(varbinds[2].value, 10);
        
        safeClose();

        if (total > 0) {
            results.push(`Pages: ${total}`);
            const sumC = blackC + colorC;
            if (sumC > 0) {
                const bw = Math.round(total * (blackC / sumC));
                const color = Math.round(total * (colorC / sumC));
                results.push(`BW Pages: ${bw}`);
                results.push(`Color Pages: ${color}`);
                if (send) send(`[HP4720-v2] SNMP: Total ${total}, Proporción ${blackC}:${colorC} -> B&N ${bw}, Color ${color}`);
            }
        }
        resolve(results.length > 0 ? results : null);
      }
    });

    setTimeout(() => { 
      if (!isClosed) {
        safeClose();
        resolve(null);
      }
    }, 5000);
  });
}

module.exports = {
  path: '', 

  scrape: async (page, printer, send = console.log) => {
    send(`[HP4720-v2] Iniciando extracción híbrida...`);
    let datos = [];

    // 1. SNMP con la nueva lógica de proporción
    const snmpRes = await getSNMPData(printer.ip, send);
    if (snmpRes) datos.push(...snmpRes);

    // 2. Web Scraping para niveles de tinta
    try {
      await page.waitForSelector('#cyanmagentayellowInkLevel, #blackInkLevel', { timeout: 10000 });
      const ink = await page.evaluate(() => {
        const getPct = id => {
            const el = document.querySelector(id);
            if (!el || !el.nextElementSibling) return null;
            const m = el.nextElementSibling.textContent.match(/(\d+)\s*%/);
            return m ? m[1] : null;
        };
        const res = [];
        const c = getPct('#cyanmagentayellowInkLevel');
        if (c) res.push(`color: ${c}%`);
        const b = getPct('#blackInkLevel');
        if (b) res.push(`black: ${b}%`);
        return res;
      });
      datos.push(...ink);
    } catch (e) {
      send(`[HP4720-v2] Error web tinta: ${e.message}`);
    }

    // 3. Fallback Web para páginas y cartuchos si SNMP falla
    if (!datos.some(d => d.includes('BW Pages'))) {
        try {
            await page.evaluate(() => { window.location.hash = '#hId-pgUsageReport'; });
            await new Promise(r => setTimeout(r, 4000));
            await page.waitForSelector('#appUsageReport-ti', { timeout: 10000 });
            
            const webData = await page.evaluate(() => {
                const totalEl = document.querySelector('#appUsageReport-ti');
                const total = totalEl ? parseInt(totalEl.textContent.replace(/,/g, ''), 10) : 0;
                
                const getVal = (labels) => {
                    const tds = Array.from(document.querySelectorAll('td'));
                    for (const td of tds) {
                        if (labels.some(l => td.textContent.toLowerCase().includes(l.toLowerCase()))) {
                            const next = td.nextElementSibling;
                            if (next) return parseInt(next.textContent.trim(), 10);
                        }
                    }
                    return 0;
                };

                const bCount = getVal(['Negro', 'Black']);
                const cCount = getVal(['Tricolor', 'Color']);
                return { total, bCount, cCount };
            });

            if (webData.total > 0) {
                datos.push(`Pages: ${webData.total}`);
                const sum = webData.bCount + webData.cCount;
                if (sum > 0) {
                    const bw = Math.round(webData.total * (webData.bCount / sum));
                    const col = Math.round(webData.total * (webData.cCount / sum));
                    datos.push(`BW Pages: ${bw}`);
                    datos.push(`Color Pages: ${col}`);
                }
            }
        } catch (e) {
            send(`[HP4720-v2] Error web páginas: ${e.message}`);
        }
    }

    return datos;
  }
};