// scrapers/hpSmartTank510.js – Scraper híbrido para HP Smart Tank 510

const snmp = require('net-snmp');

async function getSNMPData(ip, send) {
  return new Promise((resolve) => {
    if (!ip) return resolve(null);
    // OIDs proporcionados por el usuario
    const oids = [
      "1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.2.5.0", // Total Pages
      "1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.2.6.0", // B&W Pages
      "1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.2.7.0"  // Color Pages
    ];

    const session = snmp.createSession(ip, "public", { timeout: 3000, retries: 1 });
    session.get(oids, (error, varbinds) => {
      if (error) { session.close(); resolve(null); }
      else {
        const results = [];
        if (!snmp.isVarbindError(varbinds[0])) results.push(`Pages: ${varbinds[0].value}`);
        if (!snmp.isVarbindError(varbinds[1])) results.push(`BW Pages: ${varbinds[1].value}`);
        if (!snmp.isVarbindError(varbinds[2])) results.push(`Color Pages: ${varbinds[2].value}`);
        session.close();
        resolve(results.length > 0 ? results : null);
      }
    });
    setTimeout(() => { try { session.close(); } catch(e) {} resolve(null); }, 4000);
  });
}

module.exports = {
  path: '', // Niveles de tinta en el home

  scrape: async (page, printer, send = console.log) => {
    send(`[SmartTank510] Iniciando extracción híbrida...`);
    let datos = [];

    // 1. SNMP para contadores (Prioridad)
    const snmpRes = await getSNMPData(printer.ip, send);
    if (snmpRes) datos.push(...snmpRes);

    // 2. Web Scraping para Niveles de Tinta (Home)
    try {
      await page.waitForSelector('#blackInkLevel, #cyanInkLevel', { timeout: 10000 });
      const inkLevels = await page.evaluate(() => {
        function getPct(selector) {
          const el = document.querySelector(selector);
          if (!el) return null;
          const span = el.querySelector('span.off-screen-text-cls');
          if (!span) return null;
          const match = span.textContent.match(/(\d+)%/);
          return match ? match[1] : null;
        }
        const res = [];
        const black = getPct('#blackInkLevel'); if (black) res.push(`black: ${black}%`);
        const cyan = getPct('#cyanInkLevel'); if (cyan) res.push(`cyan: ${cyan}%`);
        const magenta = getPct('#magentaInkLevel'); if (magenta) res.push(`magenta: ${magenta}%`);
        const yellow = getPct('#yellowInkLevel'); if (yellow) res.push(`yellow: ${yellow}%`);
        return res;
      });
      datos.push(...inkLevels);
    } catch (e) {
      send(`[SmartTank510] Error web tinta: ${e.message}`);
    }

    // 3. Fallback Web para contadores si SNMP falló
    if (!datos.some(d => d.includes('Pages:'))) {
        try {
            await page.evaluate(() => { window.location.hash = '#hId-pgBizUsageReport'; });
            await new Promise(r => setTimeout(r, 4000));
            const webCounters = await page.evaluate(() => {
                const getVal = (labels) => {
                    const tds = Array.from(document.querySelectorAll('td'));
                    for (const td of tds) {
                        if (labels.some(l => td.innerText.toLowerCase().includes(l.toLowerCase()))) {
                            const next = td.nextElementSibling;
                            if (next) return next.innerText.trim().replace(/,/g, '');
                        }
                    }
                    return null;
                };
                return {
                    total: getVal(['Total de páginas impresas', 'Total pages printed']),
                    bw: getVal(['Blanco y negro', 'Black and white', 'B/N']),
                    color: getVal(['Color'])
                };
            });
            if (webCounters.total) {
                datos.push(`Pages: ${webCounters.total}`);
                if (webCounters.bw) datos.push(`BW Pages: ${webCounters.bw}`);
                if (webCounters.color) datos.push(`Color Pages: ${webCounters.color}`);
            }
        } catch (e) {
            send(`[SmartTank510] Error web contadores: ${e.message}`);
        }
    }

    return datos;
  }
};
