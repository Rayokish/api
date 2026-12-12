
FROM node:22-bookworm-slim

WORKDIR /app

# Install Python, FFmpeg and required system packages
RUN apt-get update && apt-get install -y \
    python3 \
    python3-venv \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Create isolated Python environment
RUN python3 -m venv /opt/venv

ENV PATH="/opt/venv/bin:$PATH"
ENV PYTHON_BIN="/opt/venv/bin/python"
ENV NODE_ENV=production

# Install Node.js dependencies
COPY package*.json ./
RUN npm install --omit=dev

# Install yt-dlp
COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# Copy application files
COPY . .

EXPOSE 8000

CMD ["npm", "start"]
