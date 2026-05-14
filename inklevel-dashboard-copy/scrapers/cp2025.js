// scrapers/cp2025.js – Scraper para HP Color LaserJet CP2025 (v3 - Web Only for Pages)

const snmp = require('net-snmp');

async function getSNMPLevels(ip, send) {
  return new Promise((resolve) => {
    if (!ip) return resolve(null);
    const oids = [
      "1.3.6.1.2.1.43.11.1.1.9.1.1", // Negro (Level)
      "1.3.6.1.2.1.43.11.1.1.9.1.2", // Cian
      "1.3.6.1.2.1.43.11.1.1.9.1.3", // Magenta
      "1.3.6.1.2.1.43.11.1.1.9.1.4", // Amarillo
      "1.3.6.1.2.1.43.10.2.1.4.1.1"  // Total Pages
    ];
    const session = snmp.createSession(ip, "public", { timeout: 2000, retries: 1 });
    session.get(oids, (error, varbinds) => {
      if (error) { session.close(); resolve(null); }
      else {
        const data = {};
        const labels = ['black', 'cyan', 'magenta', 'yellow', 'total'];
        varbinds.forEach((vb, i) => { if (!snmp.isVarbindError(vb)) data[labels[i]] = vb.value; });
        session.close();
        const results = [];
        
        // NO USAR SNMP para conteo de páginas individuales en este modelo (devuelve basura)
        // Solo usamos SNMP para el porcentaje si el valor es razonable (< 101)
        if (data.black !== undefined && data.black <= 100) results.push(`black: ${data.black}%`);
        if (data.cyan !== undefined && data.cyan <= 100) results.push(`cyan: ${data.cyan}%`);
        if (data.magenta !== undefined && data.magenta <= 100) results.push(`magenta: ${data.magenta}%`);
        if (data.yellow !== undefined && data.yellow <= 100) results.push(`yellow: ${data.yellow}%`);
        
        // El total general lo tomamos como referencia si es razonable
        if (data.total && data.total < 1000000) results.push(`Pages: ${data.total}`);
        
        resolve(results);
      }
    });
    setTimeout(() => { try { session.close(); } catch(e) {} resolve(null); }, 3000);
  });
}

module.exports = {
  path: '/info_suppliesStatus.html?tab=Status&menu=SupplyStatus',

  scrape: async (page, printer, send = console.log) => {
    send(`[CP2025-v3] Ejecutando scraper de precisión...`);
    
    let resultados = [];
    try {
        // Asegurar que estamos en la URL correcta
        const targetUrl = printer.url.includes('?') ? printer.url : (printer.url + '/info_suppliesStatus.html?tab=Status&menu=SupplyStatus');
        await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 30000 });
        
        resultados = await page.evaluate(() => {
          const metrics = [];
          const text = document.body.innerText;
          
          function findValues(label) {
              // Regex específico para el formato: Label + posible punto/dos puntos + espacio + número
              const regex = new RegExp(label + ".*?:\\s*(\\d+)", "gi");
              const found = [];
              let m;
              while ((m = regex.exec(text)) !== null) {
                  found.push(parseInt(m[1], 10));
              }
              return found;
          }

          // Buscar "Páginas impresas con este consumib"
          const pageCounts = findValues("Páginas impresas con este consumib");
          
          if (pageCounts.length >= 4) {
              // Orden HP CP2025: Negro (1), Cian (2), Magenta (3), Amarillo (4)
              const [black, cyan, magenta, yellow] = pageCounts;
              const avgColor = Math.round((cyan + magenta + yellow) / 3);
              
              metrics.push(`BW Pages: ${black}`);
              metrics.push(`Color Pages: ${avgColor}`);
              metrics.push(`Estimated Total: ${black + avgColor}`);
          } else {
              // Si no hay 4, quizás están bajo otro nombre o en otro idioma
              const altCounts = findValues("Pages printed with this supply");
              if (altCounts.length >= 4) {
                  const [black, cyan, magenta, yellow] = altCounts;
                  const avgColor = Math.round((cyan + magenta + yellow) / 3);
                  metrics.push(`BW Pages: ${black}`);
                  metrics.push(`Color Pages: ${avgColor}`);
              }
          }

          // Porcentajes desde la web (buscando el texto junto a la barra)
          const pctMatches = text.match(/(\d+)\s*%/g);
          if (pctMatches && pctMatches.length >= 4) {
              const pcts = pctMatches.map(m => m.replace('%', '').trim());
              metrics.push(`black: ${pcts[0]}%`);
              metrics.push(`cyan: ${pcts[1]}%`);
              metrics.push(`magenta: ${pcts[2]}%`);
              metrics.push(`yellow: ${pcts[3]}%`);
          }

          return metrics;
        });

    } catch (e) {
        send(`[CP2025-v3] Error web: ${e.message}`);
    }

    // Complementar con SNMP solo para lo que falte (principalmente el Total si no se pudo estimar)
    const snmpData = await getSNMPLevels(printer.ip, send);
    if (snmpData) {
        snmpData.forEach(s => {
            const key = s.split(':')[0];
            // NO SOBREESCRIBIR las páginas individuales de la web con SNMP
            if (!resultados.some(r => r.startsWith(key)) && !key.includes('Pages')) {
                resultados.push(s);
            }
            // Pero sí añadir el Total de SNMP si no tenemos nada
            if (key === 'Pages' && !resultados.some(r => r.includes('Pages'))) {
                resultados.push(s);
            }
        });
    }

    send(`[CP2025-v3] Scrape completado con ${resultados.length} métricas.`);
    return resultados;
  }
};
