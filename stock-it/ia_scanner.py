import streamlit as st
import google.generativeai as genai
from PIL import Image
import pandas as pd
import datetime
import requests
import json
import io
import gspread
from oauth2client.service_account import ServiceAccountCredentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseUpload
import streamlit.components.v1 as components

# --- CONFIGURACIÓN DE PÁGINA ---
st.set_page_config(
    page_title="StockIT Dashboard", 
    page_icon="📦", 
    layout="wide",
    initial_sidebar_state="expanded"
)

# --- CONFIGURACIÓN DE BACKEND ---
GEMINI_API_KEY = "AIzaSyBedF_pmTPRa0tRJRHUUKHtdhpkYztnEog"
GLPI_URL = "http://10.10.1.28/glpi/apirest.php"
APP_TOKEN = "C9pm63aP0bn4BwBJkMBFVPuj2nONqqIek6zGvcEF"
USER_TOKEN = "tVP1l7kTzPMy4g4AlpkoJzu2sIrXbNHNlisiarum"
GOOGLE_SHEET_ID = "1FZmDlQ7KCM04PTWwVjTLRIxHwJvAdhKorKCmX7V6Vlw"

GLPI_MAPPING = {
    "Computers > Desktop": "Computer", "Computers > Laptop": "Computer", "Computers > Server": "Computer",
    "Monitors": "Monitor",
    "Printers > Printer": "Printer", "Printers > Multifunction": "Printer",
    "Network > Switch": "NetworkEquipment", "Network > Router": "NetworkEquipment", "Network > Firewall": "NetworkEquipment", "Network > Access Point": "NetworkEquipment",
    "Devices > Keyboard": "Peripheral", "Devices > Mouse": "Peripheral", "Devices > Scanner": "Peripheral", "Devices > Webcam": "Peripheral",
    "Phones > Phone": "Phone", "Phones > Smartphone": "Phone", "Phones > Tablet": "Phone",
    "Racks": "Rack", "Enclosures": "Enclosure", "PDUs > PDU": "PDU",
    "Passive > Patch Panel": "PassiveEquipment", "Passive > Fiber Tray": "PassiveEquipment", "Passive > Otros": "PassiveEquipment",
    "Cables": "Cable", "Consumables": "Consumable", "Cartridges": "CartridgeItem", "Simcards": "Simcard", "Unmanaged devices": "UnmanagedDevice"
}

# Nuevos estados solicitados por el usuario
STATUS_MAPPING = ["Nuevo", "Usado funcional", "En desuso", "Para repuesto", "Dañado"]

genai.configure(api_key=GEMINI_API_KEY)

# Lista de modelos por prioridad (basado en disponibilidad del entorno)
MODEL_VERSIONS = ['gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-3.1-flash-lite-preview']

if 'current_model_idx' not in st.session_state:
    st.session_state.current_model_idx = 0

def get_model():
    model_name = MODEL_VERSIONS[st.session_state.current_model_idx]
    return genai.GenerativeModel(model_name), model_name

# --- CONFIGURACIÓN DE NORMALIZACIÓN ---
NORMALIZATION_MAP = {
    "dell": "DELL",
    "dell inc": "DELL",
    "hp": "HP",
    "hewlett-packard": "HP",
    "apple": "APPLE",
    "lenovo": "LENOVO",
    "logitech": "LOGITECH",
    "samsung": "SAMSUNG"
}

def normalize_text(text):
    if not text: return text
    clean_text = text.lower().strip()
    return NORMALIZATION_MAP.get(clean_text, text.strip())

# --- GOOGLE DRIVE INTEGRATION ---
DRIVE_FOLDER_ID = "1Z5I_eWfD-vEaH-H8-W6p0yR9_0Lp9_0" # Placeholder - User should update

def upload_to_drive(file_content, filename, creds):
    try:
        service = build('drive', 'v3', credentials=creds)
        file_metadata = {
            'name': filename,
            'parents': [DRIVE_FOLDER_ID] if DRIVE_FOLDER_ID else []
        }
        media = MediaIoBaseUpload(io.BytesIO(file_content), mimetype='image/jpeg')
        file = service.files().create(body=file_metadata, media_body=media, fields='id, webViewLink').execute()
        return file.get('webViewLink')
    except Exception as e:
        st.error(f"Error subiendo a Drive: {e}")
        return "N/A"

def check_duplicate_serial(serial, sheet):
    if not serial or serial == "." or "FOTO" in serial: return False
    try:
        cell = sheet.find(serial)
        return cell is not None
    except:
        return False

# --- IP ANALYZER INTEROPERABILITY ---
def check_assigned_ip(serial):
    try:
        # Buscamos en el backend del Analizador IP (Puerto 3001)
        resp = requests.get(f"http://10.10.5.189:3001/api/audit/search/{serial}", timeout=2)
        if resp.status_code == 200:
            data = resp.json()
            if data.get('found'):
                return data['data'].get('ip')
    except:
        pass
    return None

# --- DETECCIÓN DE TEMA (Centralizada con LocalStorage) ---
st.markdown("""
    <script>
        const urlParams = new URLSearchParams(window.location.search);
        let theme = urlParams.get('theme');
        if (!theme) {
            theme = localStorage.getItem('theme') || 'dark';
        } else {
            localStorage.setItem('theme', theme);
        }
        if (theme === 'dark') {
            document.documentElement.classList.add('dark');
        } else {
            document.documentElement.classList.remove('dark');
        }
    </script>
""", unsafe_allow_html=True)

theme = st.query_params.get("theme")
if not theme:
    theme = "dark" 

is_dark = theme != "light"

# --- INYECCIÓN DE CSS MAESTRO (NOC 24/7 Edition) ---
st.markdown(f"""
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;700&display=swap" rel="stylesheet">
    <style>
        :root {{
            --bg-main: #020617;
            --bg-card: #0f172a;
            --bg-card-elevated: #1e293b;
            --text-main: #f8fafc;
            --text-muted: #94a3b8;
            --accent: #f59e0b;
            --border: rgba(148, 163, 184, 0.12);
            --success: #22c55e;
        }}

        @keyframes pixelShift {{
            0% {{ transform: translate(0, 0); }}
            25% {{ transform: translate(1px, 1px); }}
            50% {{ transform: translate(-1px, 1px); }}
            75% {{ transform: translate(1px, -1px); }}
            100% {{ transform: translate(0, 0); }}
        }}

        /* Apply screen protection to the whole app container */
        [data-testid="stAppViewContainer"] {{
            background-color: var(--bg-main) !important;
            animation: pixelShift 180s infinite linear;
        }}

        /* Typography */
        html, body, [data-testid="stAppViewContainer"], .stMarkdown, p, h1, h2, h3, h4, h5, h6 {{
            font-family: 'Outfit', sans-serif !important;
            color: var(--text-main) !important;
        }}
        
        .font-mono {{
            font-family: 'JetBrains Mono', monospace !important;
        }}

        [data-testid="stHeader"] {{
            background: transparent !important;
        }}

        /* Sidebar Styles - Premium Dark */
        [data-testid="stSidebar"] {{ 
            background-color: #020617 !important; 
            border-right: 1px solid var(--border) !important;
        }}
        
        [data-testid="stSidebar"] * {{
            color: var(--text-muted) !important;
        }}
        
        [data-testid="stSidebar"] h3 {{ 
            color: var(--text-main) !important; 
            font-size: 0.9rem !important; 
            font-weight: 700 !important;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            margin-top: 2rem !important;
        }}
        
        .sidebar-logo {{ 
            padding: 1.5rem 0; 
            border-bottom: 1px solid var(--border); 
            margin-bottom: 2rem; 
        }}
        
        .logo-text {{ font-size: 1.4rem; font-weight: 700; color: var(--text-main) !important; letter-spacing: -0.5px; }}
        .logo-sub {{ font-size: 10px; font-weight: 800; color: var(--accent) !important; text-transform: uppercase; letter-spacing: 0.15em; margin-top: 2px; }}
        
        /* Sidebar Buttons */
        [data-testid="stSidebar"] .stButton > button {{ 
            width: 100% !important; 
            background-color: transparent !important; 
            color: var(--text-muted) !important; 
            border: none !important; 
            text-align: left !important; 
            padding: 0.75rem 1rem !important; 
            font-weight: 500 !important; 
            border-radius: 12px !important;
            transition: all 0.3s ease;
        }}
        [data-testid="stSidebar"] .stButton > button:hover {{ 
            background-color: rgba(255,255,255,0.05) !important; 
            color: var(--text-main) !important; 
        }}
        
        /* Main Header */
        .top-header {{ 
            background: rgba(2, 6, 23, 0.8); 
            backdrop-filter: blur(12px);
            padding: 1rem 2.5rem; 
            border-bottom: 1px solid var(--border); 
            margin: -3.5rem -5rem 2rem -5rem; 
            display: flex; 
            justify-content: space-between; 
            align-items: center;
            position: sticky;
            top: 0;
            z-index: 99;
        }}
        
        /* Cards and Forms */
        div[data-testid="stForm"], .stTabs {{ 
            background: var(--bg-card) !important; 
            border-radius: 20px !important; 
            padding: 2rem !important; 
            border: 1px solid var(--border) !important; 
            box-shadow: 0 10px 15px -3px rgba(0,0,0,0.2) !important; 
        }}

        [data-testid="stFileUploader"] section {{
            background-color: rgba(255,255,255,0.02) !important;
            border: 2px dashed var(--border) !important;
            border-radius: 16px !important;
            padding: 2rem !important;
        }}
        
        /* Inputs */
        .stTextInput input, .stSelectbox [data-baseweb="select"], .stNumberInput input {{
            background-color: #020617 !important;
            color: var(--text-main) !important;
            border-radius: 10px !important;
            border: 1px solid var(--border) !important;
        }}

        /* Buttons */
        .stButton > button {{
            border-radius: 10px !important;
            font-weight: 600 !important;
            transition: all 0.3s ease !important;
        }}

        /* Success/Info boxes */
        .stAlert {{
            background-color: var(--bg-card-elevated) !important;
            border: 1px solid var(--border) !important;
            border-radius: 12px !important;
        }}
    </style>
""", unsafe_allow_html=True)

# --- SIDEBAR ---
with st.sidebar:
    st.markdown("""<div class="sidebar-logo"><div class="logo-text">Su Presencia</div><div class="logo-sub">IT OPERATIONS</div></div>""", unsafe_allow_html=True)
    st.markdown("### Navegación Portal")
    if st.button("🏠 Control Hub"): st.markdown('<meta http-equiv="refresh" content="0; url=http://10.10.5.189:3000">', unsafe_allow_html=True)
    if st.button("🖨️ Impresoras"): st.markdown('<meta http-equiv="refresh" content="0; url=http://10.10.5.189:8000/printers">', unsafe_allow_html=True)
    st.markdown("""<div style="margin-left: 2rem; border-left: 1px solid rgba(255,255,255,0.1); padding-left: 0.5rem;"><a href="http://10.10.5.189:8000/printers?tab=supplies" style="text-decoration: none; color: #94a3b8; font-size: 0.8rem;">📦 Insumos</a></div>""", unsafe_allow_html=True)
    if st.button("📡 Analizador IP"): st.markdown('<meta http-equiv="refresh" content="0; url=http://10.10.5.189:5173">', unsafe_allow_html=True)
    if st.button("📦 StockIT Dashboard"): st.rerun()
    if st.button("🌐 Aruba Monitor"): st.markdown('<meta http-equiv="refresh" content="0; url=http://10.10.5.189:3000/aruba">', unsafe_allow_html=True)

    st.markdown("---")
    st.markdown("### ⚙️ GLPI Sync")
    glpi_st_url = st.text_input("URL API", value=GLPI_URL)

# --- CUERPO PRINCIPAL ---
st.markdown(f"""<div class="top-header"><div style="font-size: 0.9rem; color: var(--text-muted); font-weight: 600;">Gestión de Inventario | <span style="color: var(--text-main);">StockIT Dashboard</span></div><div style="font-size: 0.8rem; font-weight: 700; color: var(--text-main);">Admin IT <span style="color: #10b981; margin-left: 5px;">●</span></div></div>""", unsafe_allow_html=True)

if 'data' not in st.session_state:
    st.session_state.data = None
if 'registration_queue' not in st.session_state:
    st.session_state.registration_queue = []
if 'ai_logs' not in st.session_state:
    st.session_state.ai_logs = []

def add_ai_log(msg, level="info"):
    timestamp = datetime.datetime.now().strftime("%H:%M:%S")
    icons = {"info": "ℹ️", "success": "✅", "error": "❌", "warning": "⚠️", "wait": "⏳"}
    log_entry = f"{icons.get(level, '•')} [{timestamp}] {msg}"
    st.session_state.ai_logs.insert(0, log_entry) # Últimos primero
    if len(st.session_state.ai_logs) > 20: st.session_state.ai_logs.pop()

# --- SIDEBAR LOGS ---
with st.sidebar:
    st.markdown("### 🖥️ Estado del Servicio IA")
    if st.session_state.ai_logs:
        log_box = st.container(height=300)
        for log in st.session_state.ai_logs:
            log_box.write(log)
    else:
        st.caption("No hay actividad reciente.")
    
    if st.button("Clear Logs"):
        st.session_state.ai_logs = []
        st.rerun()

# Paso 1: Captura
if st.session_state.data is None:
    st.markdown("<h2 style='font-weight: 700; margin-bottom: 0.5rem; color: var(--text-main);'>Paso 1: Captura de Activo</h2>", unsafe_allow_html=True)
    st.markdown("<p style='color: var(--text-muted); margin-bottom: 2rem;'>Sube una foto del equipo o ingresa datos manualmente vía CSV.</p>", unsafe_allow_html=True)
    
    t1, t2 = st.tabs(["📸 Captura IA", "📝 Entrada Manual CSV"])
    
    with t1:
        foto = st.file_uploader("Capturar con Cámara / Galería", type=["jpg", "png", "jpeg"])

        if foto:
            add_ai_log("Imagen recibida del usuario", "info")
            imagen_pil = Image.open(foto)
            
            # --- Optimización de Imagen ---
            add_ai_log("Optimizando imagen para transmisión...", "wait")
            max_size = 720
            ratio = min(max_size / imagen_pil.width, max_size / imagen_pil.height)
            if ratio < 1:
                new_size = (int(imagen_pil.width * ratio), int(imagen_pil.height * ratio))
                imagen_pil = imagen_pil.resize(new_size, Image.LANCZOS)
            
            # Guardar en memoria con compresión para la IA
            img_byte_arr = io.BytesIO()
            imagen_pil.save(img_byte_arr, format='JPEG', quality=80) 
            st.session_state.opt_image_bytes = img_byte_arr.getvalue() # PERSISTIR PARA DRIVE
            opt_image = Image.open(img_byte_arr) # Imagen optimizada
            add_ai_log("Imagen lista (Compresión JPEG 80%)", "success")
            
            with st.spinner('🧙‍♂️ Analizando imagen optimizada...'):
                add_ai_log("Enviando petición a Gemini 2.0 Flash...", "wait")
                # Extraemos las categorías exactas de GLPI_MAPPING para guiar a la IA
                cat_list = "\n- ".join(list(GLPI_MAPPING.keys()))
                
                prompt = f"""
                Analiza la imagen y genera UNA sola fila en formato CSV con los campos:
                ID, TIPO_EQUIPO, MODELO, SERIAL, CANTIDAD, FECHA_REGISTRO, UBICACION_SEDE, UBICACION_ESPECIFICA, ESTADO, OBSERVACIONES, CATEGORIA, DISPONIBLE

                REGLA DE ORO DE CATEGORIZACIÓN:
                Debes elegir el valor de 'TIPO_EQUIPO' y 'CATEGORIA' EXCLUSIVAMENTE de esta lista. No inventes categorías nuevas:
                - {cat_list}

                INSTRUCCIONES ADICIONALES:
                - Si es una Tablet (iPad, Samsung Tab, etc), usa SIEMPRE: 'Phones > Tablet'.
                - MODELO: Usa nombres comerciales completos (ej: 'iPad Pro 11 pulg 4ta Gen', 'Laptop Dell Latitude 5420').
                - SERIAL: Extrae el serial físico o etiqueta. Si no es visible, pon 'TOMAR_FOTO_SERIAL'.
                - FORMATO: Genera solo la línea CSV, sin texto adicional, sin encabezados.
                - SEPARADOR: Usa coma (,).
                """
                
                # --- Lógica de Cola de Espera ---
                import time
                success = False
                attempt = 1
                status_placeholder = st.empty()
                
                # Obtener modelo inicial
                current_model, current_model_name = get_model()
                
                while not success:
                    try:
                        response = current_model.generate_content([prompt, opt_image])
                        res = [r.strip() for r in response.text.strip().split(',')]
                        if len(res) >= 12:
                            add_ai_log(f"Datos extraídos con {current_model_name}: {res[2]}", "success")
                            st.session_state.data = {
                                "tipo_equipo": res[1], "modelo": res[2], "serial": res[3],
                                "cantidad": res[4], "fecha": res[5], "sede": res[6],
                                "ubicacion": res[7], "estado": res[8], "obs": res[9],
                                "categoria": res[10], "disponible": res[11]
                            }
                            success = True
                            st.rerun()
                        break
                    except Exception as e:
                        err_msg = str(e)
                        add_ai_log(f"Intento {attempt} fallido: {err_msg[:50]}...", "warning")
                        
                        # Si llevamos muchos intentos, probar con otro modelo
                        if attempt % 5 == 0:
                            st.session_state.current_model_idx = (st.session_state.current_model_idx + 1) % len(MODEL_VERSIONS)
                            current_model, current_model_name = get_model()
                            add_ai_log(f"🔄 Cambiando a modelo de respaldo: {current_model_name}", "info")
                        
                        if "503" in err_msg or "429" in err_msg or "quota" in err_msg.lower():
                            status_placeholder.markdown(f"""
                                <div style="background-color: #450a0a; color: #fecaca; padding: 1rem; border-radius: 8px; border-left: 5px solid #ef4444;">
                                    <b>⚠️ IA saturada o sin cuota (Intento {attempt})</b><br>
                                    Usando: {current_model_name}<br>
                                    Error: {err_msg[:100]}...
                                </div>
                            """, unsafe_allow_html=True)
                            time.sleep(3); attempt += 1; continue
                        else:
                            add_ai_log(f"Error crítico: {err_msg}", "error")
                            st.error(f"Error fatal en IA: {err_msg}")
                            if st.button("Reintentar"): st.rerun()
                            break

    with t2:
        st.markdown("##### Pegar CSV de Inventario")
        st.caption("Formato: ID, TIPO, MODELO, SERIAL, CANTIDAD, FECHA, SEDE, UBICACION, ESTADO, OBS, CATEGORIA, DISP")
        csv_input = st.text_area("Pega aquí una o varias líneas CSV:", height=150, placeholder='.,Computers > Laptop,Dell Latitude 5420,ABC123XYZ,1,2026-04-30,Castellana,Sistemas,Nuevo,,Computers > Laptop,Si')
        
        if st.button("📥 Procesar Texto CSV"):
            if not csv_input.strip():
                st.warning("⚠️ El área de texto está vacía.")
                st.stop()
                
            lines = csv_input.strip().split('\n')
            count_added = 0
            for line in lines:
                # Soportar comas o puntos y comas
                separator = ';' if ';' in line else ','
                res = [r.strip().replace('"', '') for r in line.split(separator)]
                
                if len(res) >= 4: # Mínimo: ID, Tipo, Modelo, Serial
                    # Rellenar con valores por defecto si faltan columnas
                    tipo_p = res[1] if len(res) > 1 else "Otros"
                    mod_p = res[2] if len(res) > 2 else "Modelo Desconocido"
                    ser_p = res[3] if len(res) > 3 else "SN-N/A"
                    cant_p = res[4] if len(res) > 4 else "1"
                    fec_p = res[5] if len(res) > 5 else datetime.date.today().strftime('%Y-%m-%d')
                    sede_p = res[6] if len(res) > 6 else "Castellana"
                    ub_p = res[7] if len(res) > 7 else "Sistemas"
                    est_p = res[8] if len(res) > 8 else "Nuevo"
                    cat_p = res[10] if len(res) > 10 else tipo_p
                    
                    new_item = {
                        "tipo": tipo_p, "modelo": normalize_text(mod_p), "serial": ser_p,
                        "cantidad": cant_p, "fecha": fec_p, "sede": sede_p,
                        "ubicacion": ub_p, "estado": est_p, "destino": "glpi",
                        "opt_image_bytes": None
                    }
                    st.session_state.registration_queue.append(new_item)
                    count_added += 1
            
            if count_added > 0:
                st.success(f"✅ Se añadieron {count_added} equipos a la cola.")
                st.rerun()
            else:
                st.error("❌ No se detectó un formato válido (mínimo 4 columnas: ID, Tipo, Modelo, Serial).")
                        

# Paso 2: Formulario / Confirmación
if st.session_state.data:
    st.markdown("<h2 style='font-weight: 700; margin-bottom: 2rem; color: var(--text-main);'>Confirmar Registro</h2>", unsafe_allow_html=True)
    
    with st.form("main_form"):
        st.markdown("#### Datos extraídos por IA")
        
        # Mapeo de opciones para evitar errores de comparación de strings
        destinos_map = {
            "Google Sheets (Directo al Inventario)": "sheets",
            "GLPI (API de Activos)": "glpi"
        }
        choice = st.radio("Destino de los datos:", list(destinos_map.keys()), index=0, horizontal=True)
        destino_key = destinos_map[choice]
        st.markdown("---")
        
        c1, c2, c3 = st.columns(3)
        with c1:
            modelo = st.text_input("Modelo del Equipo", st.session_state.data['modelo'])
            sede = st.text_input("Sede", st.session_state.data['sede'])
        with c2:
            serial = st.text_input("Serial / Placa", st.session_state.data['serial'])
            # Interoperabilidad: Verificar IP
            assigned_ip = check_assigned_ip(serial)
            if assigned_ip:
                st.info(f"🌐 IP Asignada Detectada: **{assigned_ip}**")
            ubic_esp = st.text_input("Ubicación Específica", st.session_state.data['ubicacion'])
        with c3:
            estado_ia = st.session_state.data['estado']
            estado = st.selectbox("Estado del Activo", STATUS_MAPPING, 
                                 index=STATUS_MAPPING.index(estado_ia) if estado_ia in STATUS_MAPPING else 1)
            cantidad = st.number_input("Cantidad", value=int(st.session_state.data['cantidad']) if st.session_state.data['cantidad'].isdigit() else 1)
        
        st.markdown("---")
        c4, c5 = st.columns(2)
        with c4:
            tipo = st.selectbox("Categoría / Tipo", list(GLPI_MAPPING.keys()), 
                               index=list(GLPI_MAPPING.keys()).index(st.session_state.data['categoria']) if st.session_state.data['categoria'] in GLPI_MAPPING else 0)
        with c5:
            try:
                date_val = datetime.datetime.strptime(st.session_state.data['fecha'], '%Y-%m-%d').date()
            except:
                date_val = datetime.date.today()
            fecha_reg_dt = st.date_input("Fecha de Registro", value=date_val)
            fecha_reg = fecha_reg_dt.strftime('%Y-%m-%d')

        submit_btn = st.form_submit_button("➕ AÑADIR A COLA DE REGISTRO")

        if submit_btn:
            # Normalización Forzada
            modelo_norm = normalize_text(modelo)
            tipo_norm = tipo
            
            # Validación de Duplicados local en la cola
            if any(item['serial'] == serial for item in st.session_state.registration_queue):
                st.error("❌ Este serial ya está en la cola de registro.")
                st.stop()

            # Preparar objeto para la cola
            new_item = {
                "tipo": tipo_norm, "modelo": modelo_norm, "serial": serial,
                "cantidad": cantidad, "fecha": fecha_reg, "sede": sede,
                "ubicacion": ubic_esp, "estado": estado, "destino": destino_key,
                "opt_image_bytes": st.session_state.get('opt_image_bytes')
            }
            st.session_state.registration_queue.append(new_item)
            st.success(f"📦 {modelo_norm} añadido a la cola ({len(st.session_state.registration_queue)} items)")
            st.session_state.data = None
            if 'opt_image_bytes' in st.session_state: del st.session_state.opt_image_bytes

    if st.button("📸 Volver a Tomar Foto"):
        st.session_state.data = None
        if 'opt_image_bytes' in st.session_state: del st.session_state.opt_image_bytes
        st.rerun()

# --- SECCIÓN DE COLA Y REGISTRO MASIVO (BATCH) ---
# Movido fuera del bloque "if data" para que sea siempre visible si hay items
if st.session_state.registration_queue:
    st.markdown("---")
    st.markdown(f"### 📋 Cola de Registro Masivo ({len(st.session_state.registration_queue)} items)")
    
    df_queue = pd.DataFrame(st.session_state.registration_queue)[['modelo', 'serial', 'tipo', 'destino']]
    st.table(df_queue)
    
    col_q1, col_q2 = st.columns(2)
    with col_q1:
        if st.button("🚀 PROCESAR REGISTRO MASIVO (BATCH)", type="primary"):
            try:
                scope = ["https://spreadsheets.google.com/feeds", "https://www.googleapis.com/auth/drive"]
                creds = ServiceAccountCredentials.from_json_keyfile_name('stock-it/credentials.json', scope)
                client_gs = gspread.authorize(creds)
                sheet = client_gs.open_by_key(GOOGLE_SHEET_ID).sheet1
                
                batch_rows = []
                processed_count = 0
                
                with st.status("Procesando cola...", expanded=True) as status:
                    for item in st.session_state.registration_queue:
                        status.write(f"Procesando {item['modelo']}...")
                        
                        # 1. Drive (Opcional)
                        photo_link = "N/A"
                        if item.get('opt_image_bytes'):
                            photo_link = upload_to_drive(item['opt_image_bytes'], f"ACTIVO_{item['serial']}.jpg", creds)
                        
                        if item['destino'] == "sheets":
                            # Duplicados en Sheets
                            if check_duplicate_serial(item['serial'], sheet):
                                status.update(label=f"⚠️ Saltado: {item['serial']} ya existe.", state="error")
                                continue
                            
                            # 2. Preparar Fila
                            timestamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                            row = [".", item['tipo'], item['modelo'], item['serial'], item['cantidad'], item['fecha'], item['sede'], item['ubicacion'], item['estado'], "", item['tipo'], "Si", photo_link, timestamp, "Admin IT"]
                            batch_rows.append(row)
                        else:
                            # Lógica GLPI
                            headers = {"Content-Type": "application/json", "App-Token": APP_TOKEN, "Authorization": f"user_token {USER_TOKEN}"}
                            try:
                                s_resp = requests.get(f"{GLPI_URL}/initSession", headers=headers)
                                if s_resp.status_code == 200:
                                    stoken = s_resp.json()['session_token']
                                    h_auth = {"Content-Type": "application/json", "App-Token": APP_TOKEN, "Session-Token": stoken}
                                    ep = GLPI_MAPPING.get(item['tipo'], "Computer")
                                    payload = {"input": {"name": item['modelo'], "serial": item['serial'], "comment": f"Sede: {item['sede']} | Ubic: {item['ubicacion']} | Estado: {item['estado']} | Link Foto: {photo_link}"}}
                                    requests.post(f"{GLPI_URL}/{ep}", headers=h_auth, data=json.dumps(payload))
                                    requests.get(f"{GLPI_URL}/killSession", headers=h_auth)
                            except: pass
                        
                        processed_count += 1

                    # 3. Escritura por Lotes (Solo para Sheets)
                    if batch_rows:
                        sheet.append_rows(batch_rows)
                    
                    status.update(label=f"✅ Registro de {processed_count} items completado.", state="complete")
                    st.balloons()
                    st.session_state.registration_queue = []
                    st.rerun()

            except Exception as e:
                st.error(f"Error en el procesamiento masivo: {e}")
    
    with col_q2:
        if st.button("🗑️ Limpiar Cola"):
            st.session_state.registration_queue = []
            st.rerun()

st.markdown("<p style='text-align: center; color: var(--text-muted); font-size: 10px; margin-top: 5rem;'>STOCKIT IA SCANNER v7.0 | Optimización Global 2026</p>", unsafe_allow_html=True)

# Auto-Rotate Script Injection
components.html("<script src='http://10.10.5.189:3000/auto-rotate.js'></script>", height=0, width=0)
