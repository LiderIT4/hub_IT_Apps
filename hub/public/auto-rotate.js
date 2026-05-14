(function() {
    // Definimos el orden de rotación de las aplicaciones
    const apps = [
        "http://10.10.5.189:3000/aruba",     // Aruba Monitor
        "http://10.10.5.189:8000/printers"  // Impresoras (Inklevel Dashboard)
    ];
    
    let idleTime = 0;
    let sidebarIdleTime = 0;
    const IDLE_LIMIT = 30; // 30 Segundos para rotación
    const SIDEBAR_IDLE_LIMIT = 5; // 5 Segundos para esconder sidebar

    function showSidebar() {
        const sidebar = document.querySelector('.sidebar') || document.querySelector('aside');
        if (sidebar) {
            sidebar.classList.remove('sidebar-hidden');
            document.body.classList.remove('hide-sidebar');
            sidebarIdleTime = 0; // Reset timer when shown
        }
    }

    function resetRotationTimer() {
        idleTime = 0;
    }

    // Asegurarse de que exista el trigger en el DOM
    function ensureTriggerExists() {
        if (!document.querySelector('.sidebar-trigger')) {
            const trigger = document.createElement('div');
            trigger.className = 'sidebar-trigger';
            trigger.title = 'Mostrar Menú';
            document.body.appendChild(trigger);
            
            // Evento para mostrar al hacer hover en la pestaña
            trigger.addEventListener('mouseenter', showSidebar);
        }
    }

    // Inicialización
    ensureTriggerExists();

    // Escuchar eventos de actividad del usuario (SOLO para rotación de páginas)
    window.addEventListener('mousemove', resetRotationTimer, true);
    window.addEventListener('mousedown', resetRotationTimer, true);
    window.addEventListener('keydown', resetRotationTimer, true);
    window.addEventListener('scroll', resetRotationTimer, true);

    // Si el mouse entra al sidebar, reseteamos el timer de ocultamiento
    document.addEventListener('mouseover', (e) => {
        const sidebar = document.querySelector('.sidebar') || document.querySelector('aside');
        if (sidebar && sidebar.contains(e.target)) {
            sidebarIdleTime = 0;
        }
    }, true);

    function getCookie(name) {
        const nameEQ = name + "=";
        const ca = document.cookie.split(';');
        for (let i = 0; i < ca.length; i++) {
            let c = ca[i];
            while (c.charAt(0) == ' ') c = c.substring(1, c.length);
            if (c.indexOf(nameEQ) == 0) return c.substring(nameEQ.length, c.length);
        }
        return null;
    }

    // Revisar inactividad cada segundo
    setInterval(function() {
        const sidebar = document.querySelector('.sidebar') || document.querySelector('aside');
        
        // 1. Lógica de Ocultar Sidebar
        if (sidebar && !sidebar.classList.contains('sidebar-hidden')) {
            sidebarIdleTime++;
            if (sidebarIdleTime >= SIDEBAR_IDLE_LIMIT) {
                // Verificar si el mouse está sobre el sidebar antes de ocultar
                const isHoveringSidebar = sidebar.matches(':hover');
                if (!isHoveringSidebar) {
                    sidebar.classList.add('sidebar-hidden');
                    document.body.classList.add('hide-sidebar');
                } else {
                    sidebarIdleTime = 0;
                }
            }
        }

        // 2. Lógica de Rotación de Páginas
        // Si la rotación está desactivada por el usuario, no hacer nada
        if (getCookie('autoRotate') === 'false') {
            idleTime = 0;
            return;
        }

        idleTime++;
        if (idleTime >= IDLE_LIMIT) {
            const currentUrl = window.location.href;
            let currentIndex = apps.findIndex(app => {
                const path = app.replace("http://10.10.5.189", "").split('?')[0];
                return currentUrl.includes(path) && path !== "";
            });
            
            if (currentUrl === "http://10.10.5.189:3000/" || currentUrl.startsWith("http://10.10.5.189:3000/?")) {
                currentIndex = 0;
            }

            if (currentIndex === -1) currentIndex = 0;
            const nextIndex = (currentIndex + 1) % apps.length;
            const nextUrlStr = apps[nextIndex];
            
            if (window !== window.parent) {
                window.parent.location.href = nextUrlStr;
            } else {
                window.location.href = nextUrlStr;
            }
        }
    }, 1000);
})();
