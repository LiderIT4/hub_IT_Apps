# Dockerfile para Control Hub
FROM node:20-alpine

WORKDIR /app

# Copiar archivos de dependencia
COPY package*.json ./

# Instalar dependencias
RUN npm install --production

# Copiar el resto de la aplicación
COPY . .

EXPOSE 3000

CMD ["npm", "start"]
