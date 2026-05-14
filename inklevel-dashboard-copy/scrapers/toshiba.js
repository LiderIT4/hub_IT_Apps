// scrapers/toshiba.js – Scraper para Toshiba e-STUDIO (v4 - Resilient Table Search)

const snmp = require('net-snmp');

async function getSNMPData(ip, send) {
  return new Promise((resolve) => {
    if (!ip) return resolve(null);
    const oids = [
      "1.3.6.1.2.1.43.10.2.1.4.1.1",          // Total
      "1.3.6.1.4.1.1129.2.3.50.1.3.2.1.3.1", // B&N (v2)
      "1.3.6.1.4.1.1129.2.3.50.1.3.2.1.3.2", // Color (v2)
      "1.3.6.1.2.1.43.11.1.1.9.1.1",          // Cyan %
      "1.3.6.1.2.1.43.11.1.1.9.1.2",          // Magenta %
      "1.3.6.1.2.1.43.11.1.1.9.1.3",          // Yellow %
      "1.3.6.1.2.1.43.11.1.1.9.1.4",          // Black %
    ];
    const session = snmp.createSession(ip, "public", { timeout: 3000, retries: 1 });
    session.get(oids, (error, varbinds) => {
      if (error) { session.close(); resolve(null); }
      else {
        const results = [];
        if (!snmp.isVarbindError(varbinds[0])) results.push(`Pages: ${varbinds[0].value}`);
        if (!snmp.isVarbindError(varbinds[1])) results.push(`BW Pages: ${varbinds[1].value}`);
        if (!snmp.isVarbindError(varbinds[2])) results.push(`Color Pages: ${varbinds[2].value}`);
        const colors = ['cyan', 'magenta', 'yellow', 'black'];
        for (let i = 0; i < 4; i++) {
          const vb = varbinds[i + 3];
          if (vb && !snmp.isVarbindError(vb)) results.push(`${colors[i]}: ${vb.value}%`);
        }
        session.close();
        resolve(results.length > 0 ? results : null);
      }
    });
    setTimeout(() => { try { session.close(); } catch(e) {} resolve(null); }, 4000);
  });
}

module.exports = {
  path: '',
  scrape: async function (page, printer, send = console.log) {
    send(`[Toshiba-v4] Iniciando escaneo...`);
    let resultados = [];

    // 1. SNMP
    const snmpRes = await getSNMPData(printer.ip, send);
    if (snmpRes) resultados.push(...snmpRes);

    // 2. WEB FALLBACK (Si falta el desglose)
    const hasBreakdown = resultados.some(r => r.includes('BW Pages:')) && resultados.some(r => r.includes('Color Pages:'));
    
    if (!hasBreakdown) {
      try {
        send(`[Toshiba-v4] SNMP no trajo desglose, intentando Web Scraping...`);
        // Ir a la página de contadores directamente
        await page.goto(printer.url + '/?MAIN=COUNTER', { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
        await new Promise(r => setTimeout(r, 4000));

        const frames = page.frames();
        for (const frame of frames) {
            const counts = await frame.evaluate(() => {
                const tds = Array.from(document.querySelectorAll('td'));
                // Buscamos la celda que diga "Total" y que esté al final de una tabla de contadores
                // El patrón en Toshiba es una fila que tiene [Etiqueta, Color, Bicolor, Negro, Total]
                const totalTd = tds.find(td => td.innerText.trim() === 'Total' && td.nextElementSibling && /\d+/.test(td.nextElementSibling.innerText));
                if (totalTd && totalTd.parentElement) {
                    const rowCells = Array.from(totalTd.parentElement.querySelectorAll('td'));
                    if (rowCells.length >= 5) {
                        const color = parseInt(rowCells[1].innerText.replace(/[^0-9]/g, ''), 10) || 0;
                        const bicolor = parseInt(rowCells[2].innerText.replace(/[^0-9]/g, ''), 10) || 0;
                        const black = parseInt(rowCells[3].innerText.replace(/[^0-9]/g, ''), 10) || 0;
                        const grandTotal = parseInt(rowCells[4].innerText.replace(/[^0-9]/g, ''), 10) || 0;
                        return { total: grandTotal, bw: black, color: color + bicolor };
                    }
                }
                return null;
            });
            if (counts) {
                if (counts.total && !resultados.some(r => r.startsWith('Pages:'))) resultados.push(`Pages: ${counts.total}`);
                resultados.push(`BW Pages: ${counts.bw}`);
                resultados.push(`Color Pages: ${counts.color}`);
                send(`[Toshiba-v4] Datos extraídos de la web correctamente.`);
                break;
            }
        }
      } catch (e) {
        send(`[Toshiba-v4] Error web: ${e.message}`);
      }
    }

    return resultados;
  }
};
