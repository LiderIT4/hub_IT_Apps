# 🛡️ IT Support Central - Ecosistema de Monitoreo NOC

Este documento proporciona una visión integral del proyecto de Hub de Aplicaciones diseñado para el centro de operaciones de red (NOC).

---

## 1. Visión General (El Hub)
El **IT Support Central** actúa como un portal maestro y orquestador. Su función principal es centralizar múltiples aplicaciones de monitoreo bajo una única interfaz coherente, eliminando la necesidad de manejar múltiples pestañas o credenciales dispersas.

### Componentes Core:
*   **Orquestador de Rotación**: Sistema `auto-rotate.js` que alterna automáticamente entre dashboards cada 30 segundos.
*   **Sincronización Global**: Uso de Cookies para persistir estados (Rotación ON/OFF, Tema) a través de todos los micro-sitios.
*   **Gestión de Inactividad**: Ocultamiento inteligente de menús para prevenir distracciones y optimizar el área de datos.

---

## 2. Diseño de Interfaz (NOC UI)
El diseño se basa en principios de **Legibilidad Extrema** y **Protección de Hardware**.

*   **Aesthetics**: Estilo *Glassmorphism* (fondos translúcidos con desenfoque), bordes de acento en ámbar (Aruba style) y modo oscuro profundo para reducir la fatiga visual.
*   **Sidebar Inteligente**: 
    *   **Trigger Tab**: Pestaña vertical mínima que permite desplegar el menú solo cuando es necesario.
    *   **Responsive**: Diseño que se adapta a pantallas de gran formato y estaciones de trabajo.
*   **Anti Burn-in**: Sistema de *Pixel Shift* imperceptible que desplaza la interfaz 1px periódicamente para evitar que los elementos estáticos dañen los paneles LED/OLED.

---

## 3. Funcionamiento de Aplicaciones

### 📡 Aruba WAN Monitor
Monitoreo en tiempo real del estado de los enlaces SD-WAN de todas las sedes.
*   **Lógica de Salud Avanzada**: Clasificación automática entre "Operativo", "Degradado" o "Caído" basada en el estado real de las interfaces WAN.
*   **Control de Monitoreo**: Posibilidad de marcar qué interfaces específicas influyen en la salud del sitio.
*   **Visualización de Tráfico**: Integración de throughput (In/Out) por cada enlace.

### 🖨️ Printer Monitor (Inklevel)
Control centralizado de suministros y errores de impresión.
*   **Automatización SNMP**: Scrapers personalizados para HP y Xerox que extraen niveles de tóner y contadores.
*   **Alertas de Consumibles**: Indicadores visuales críticos cuando los niveles caen por debajo del umbral operativo.

---

## 4. Arquitectura Técnica
*   **Frontend**: React (Aruba), HTML5/JS Vanilla (Hub/Printers) con Tailwind CSS y CSS Variables personalizadas.
*   **Backend**: Node.js / Express con integración de APIs de terceros (SilverPeak Orchestrator) y servicios SNMP.
*   **Comunicación**: WebSockets para actualizaciones en tiempo real sin necesidad de recargar la página.

---

## 5. Recomendaciones de Mejora (Roadmap)

### Corto Plazo (Q2)
*   **Centralización de Logs**: Implementar un sistema de logging (como Winston) para trazar errores de los scrapers de impresoras en un solo archivo.
*   **Notificaciones Push**: Integrar notificaciones de escritorio para cambios críticos de estado (ej: Sede Medellín CAÍDA).

### Medio Plazo (Q3)
*   **Dashboard Histórico**: Base de datos para almacenar métricas de ancho de banda y generar reportes de disponibilidad mensual (SLA).
*   **Modo Quiosco**: Configuración simplificada para despliegue automático en Chromebit o Raspberry Pi.

### Largo Plazo (Q4)
*   **Inteligencia Predictiva**: Usar patrones históricos para alertar sobre posibles fallos de enlaces antes de que ocurran (Análisis de tendencias de latencia).
*   **Mobile App**: Versión ligera del hub para visualización rápida desde dispositivos móviles.

---
**Desarrollado por**: Antigravity AI
**Estado**: Operativo / Fase de Optimización 
