// scrapers/hp477dw.js – Scraper para HP PageWide Pro 477dw (v3 - Strict Web Priority for Totals)

const snmp = require('net-snmp');
const fs = require('fs');
const path = require('path');

async function getSNMPInkLevels(ip, send) {
  return new Promise((resolve) => {
    if (!ip) return resolve(null);
    const oids = [
      "1.3.6.1.2.1.43.11.1.1.9.1.1", // Yellow
      "1.3.6.1.2.1.43.11.1.1.9.1.2", // Magenta
      "1.3.6.1.2.1.43.11.1.1.9.1.3", // Cyan
      "1.3.6.1.2.1.43.11.1.1.9.1.4", // Black
    ];
    const session = snmp.createSession(ip, "public", { timeout: 2000, retries: 1 });
    session.get(oids, (error, varbinds) => {
      if (error) { session.close(); resolve(null); }
      else {
        const res = [];
        const colors = ['yellow', 'magenta', 'cyan', 'black'];
        varbinds.forEach((vb, i) => {
          if (!snmp.isVarbindError(vb)) {
            let val = vb.value;
            if (val < 0) val = 0; if (val > 100) val = 100;
            res.push(`${colors[i]}: ${val}%`);
          }
        });
        session.close();
        resolve(res.length > 0 ? res : null);
      }
    });
    setTimeout(() => { try { session.close(); } catch(e) {} resolve(null); }, 3000);
  });
}

module.exports = {
  path: '', 

  scrape: async (page, printer, send = console.log, credentials) => {
    send(`[hp477dw-v3] Iniciando escaneo de alta precisión (Prioridad Web para contadores)...`);
    let datos = [];
    const creds = credentials || { user: 'Admin', pass: 'SPdinn9742**' };

    // 1. OBTENER TOTALES POR WEB (Para evitar el contador de motor de SNMP)
    try {
      await page.evaluate(() => { window.location.hash = '#hId-pgUsageReport'; });
      await new Promise(r => setTimeout(r, 5000));

      // Detección y manejo de Login
      const needsLogin = await page.evaluate(() => {
        return !!document.querySelector('input[type="password"]') || !!document.querySelector('#login_btn');
      });

      if (needsLogin) {
        send(`🔓 [hp477dw-v3] Login requerido para reporte de uso...`);
        await page.evaluate((u, p) => {
          const uF = document.querySelector('input[type="text"], #i_user, #username') || document.querySelectorAll('input')[0];
          const pF = document.querySelector('input[type="password"], #i_password, #password');
          if (uF) uF.value = u; if (pF) pF.value = p;
          const btn = document.querySelector('#login_btn, #signInBtn, input[type="submit"]');
          if (btn) btn.click();
        }, creds.user, creds.pass);
        await new Promise(r => setTimeout(r, 7000));
        await page.evaluate(() => { window.location.hash = '#hId-pgUsageReport'; });
        await new Promise(r => setTimeout(r, 5000));
      }

      const webTotals = await page.evaluate(() => {
        function getVal(labels) {
          const tds = Array.from(document.querySelectorAll('td'));
          for (const td of tds) {
            if (labels.some(l => td.innerText.toLowerCase().includes(l.toLowerCase()))) {
              const next = td.nextElementSibling;
              if (next) {
                const v = next.innerText.trim().replace(/,/g, '');
                if (/\d+/.test(v)) return v.match(/\d+/)[0];
              }
            }
          }
          return null;
        }
        return {
          total: getVal(['Total de páginas impresas', 'Total pages printed', 'Total de páginas']),
          bw: getVal(['blanco y negro', 'black and white', 'monocrom', 'b/n']),
          color: getVal(['páginas color', 'color pages', 'color'])
        };
      });

      if (webTotals.total) {
        datos.push(`Pages: ${webTotals.total}`);
        if (webTotals.bw) datos.push(`BW Pages: ${webTotals.bw}`);
        if (webTotals.color) datos.push(`Color Pages: ${webTotals.color}`);
        send(`[hp477dw-v3] Contadores web obtenidos: Total ${webTotals.total} | B/N ${webTotals.bw} | Color ${webTotals.color}`);
      }
    } catch (e) {
      send(`[hp477dw-v3] Error en contadores web: ${e.message}`);
    }

    // 2. OBTENER NIVELES DE TINTA (SNMP o Web)
    const snmpInk = await getSNMPInkLevels(printer.ip, send);
    if (snmpInk) {
      datos.push(...snmpInk);
    } else {
      // Fallback web para tinta
      try {
        await page.evaluate(() => { window.location.hash = '#hId-inkStatus'; });
        await new Promise(r => setTimeout(r, 3000));
        const inkWeb = await page.$$eval('.ink-inkLevel-tile', nodes => nodes.map(n => {
            const txt = n.innerText.toLowerCase();
            const pct = (txt.match(/(\d+)\s*%/) || ['0','0'])[1];
            if (txt.includes('cyan')) return `cyan: ${pct}%`;
            if (txt.includes('magenta')) return `magenta: ${pct}%`;
            if (txt.includes('yellow')) return `yellow: ${pct}%`;
            if (txt.includes('black')) return `black: ${pct}%`;
            return null;
        }).filter(x => x));
        datos.push(...inkWeb);
      } catch (e) {}
    }

    return datos;
  }
};
