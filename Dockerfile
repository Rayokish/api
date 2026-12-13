
FROM node:22-bookworm-slim

WORKDIR /app

# System dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    ffmpeg \
    ca-certificates \
    curl \
    unzip \
    && rm -rf /var/lib/apt/lists/*

# Install Deno
ENV DENO_INSTALL=/usr/local

RUN curl -fsSL https://deno.land/install.sh | sh

# Python virtual environment
RUN python3 -m venv /opt/venv

ENV PATH="/opt/venv/bin:/usr/local/bin:$PATH"
ENV PYTHON_BIN="/opt/venv/bin/python"
ENV DENO_DIR="/tmp/deno"
ENV NODE_ENV=production

# Install Node dependencies
COPY package*.json ./

RUN npm install --omit=dev

# Install current yt-dlp and its EJS dependencies
COPY requirements.txt ./

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt && \
    pip install --no-cache-dir --upgrade "yt-dlp[default]"

# Verify actual system installations
RUN echo "===== yt-dlp =====" && \
    /opt/venv/bin/yt-dlp --version && \
    echo "===== Deno =====" && \
    deno --version && \
    echo "===== FFmpeg =====" && \
    ffmpeg -version | head -n 1 && \
    echo "===== Node =====" && \
    node --version && \
    echo "===== Python =====" && \
    python --version

# Copy application
COPY . .

EXPOSE 10000

CMD ["npm", "start"]
