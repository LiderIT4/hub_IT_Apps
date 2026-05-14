# Dockerfile para StockIT IA Scanner
FROM python:3.11-slim

WORKDIR /app

# Instalar dependencias del sistema para procesamiento de imágenes
RUN apt-get update && apt-get install -y \
    build-essential \
    libgl1-mesa-glx \
    && rm -rf /var/lib/apt/lists/*

# Copiar requerimientos
# Asumimos que existe un requirements.txt, si no, lo crearemos ahora
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8501

HEALTHCHECK CMD curl --fail http://localhost:8501/_stcore/health

CMD ["streamlit", "run", "ia_scanner.py", "--server.port=8501", "--server.address=0.0.0.0"]
