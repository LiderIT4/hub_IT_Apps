// scrapers/hp_m1212nf.js – Scraper para HP LaserJet M1212nf MFP (v6 - Clean Slate)

module.exports = {
  path: '/SSI/supply_status.htm',

  scrape: async (page, printer, send = console.log) => {
    send(`[M1212nf-v6] ¡INICIANDO LIMPIEZA TOTAL DE DATOS!`);
    let datos = [];

    try {
      await page.waitForSelector('.hpGasGaugeBorder, body', { timeout: 15000 });
      
      const metrics = await page.evaluate(() => {
        const res = [];
        // 1. Nivel de tinta
        const barra = document.querySelector('.hpGasGaugeBorder td');
        if (barra) {
          const estilo = barra.getAttribute('style');
          const match = estilo && estilo.match(/width\s*:\s*(\d+)%/i);
          if (match) res.push(`black: ${match[1]}%`);
        }

        // 2. Conteo del suministro (ej. 1395)
        const text = document.body.innerText;
        const match = text.match(/Páginas impresas con este consumible.*?:?\s*(\d+)/i) || 
                      text.match(/Pages printed with this supply.*?:?\s*(\d+)/i);
        
        if (match) {
            const count = match[1];
            // FORZAR: Ambos campos (Total y B/N) mostrarán el valor del suministro actual
            res.push(`Pages: ${count}`);
            res.push(`BW Pages: ${count}`);
            res.push(`status: online`);
        }

        return res;
      });
      datos.push(...metrics);
    } catch (e) {
      send(`[M1212nf-v6] Error web: ${e.message}`);
    }

    send(`[M1212nf-v6] Scrape finalizado. Datos a enviar: ${datos.join(' | ')}`);
    return datos;
  }
};
