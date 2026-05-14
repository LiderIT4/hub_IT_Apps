from flask import Flask, render_template, jsonify

app = Flask(__name__)

# Configuración básica
APP_NAME = "StockIT"
PORT = 8050

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/status')
def status():
    return jsonify({"status": "running", "project": APP_NAME})

if __name__ == '__main__':
    print(f"[*] {APP_NAME} iniciando en http://localhost:{PORT}")
    app.run(host='0.0.0.0', port=PORT, debug=False)
