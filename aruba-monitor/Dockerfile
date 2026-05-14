# Stage 1: Build Frontend
FROM node:20-slim as build-frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: Backend & Final Image
FROM node:20-slim
WORKDIR /app
COPY backend/package*.json ./backend/
RUN cd backend && npm install --production
COPY backend/ ./backend/

# Copy frontend build to backend/public or separate for Nginx
COPY --from=build-frontend /app/frontend/dist ./frontend/dist

ENV PORT=3000
EXPOSE 3000

CMD ["node", "backend/app.js"]
