
FROM node:22-bookworm-slim

WORKDIR /app

# ============================================================
# SYSTEM DEPENDENCIES
# ============================================================

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    ffmpeg \
    ca-certificates \
    curl \
    unzip \
    && rm -rf /var/lib/apt/lists/*

# ============================================================
# INSTALL DENO
# ============================================================

ENV DENO_INSTALL=/usr/local

RUN curl -fsSL https://deno.land/install.sh | sh

# ============================================================
# PYTHON VIRTUAL ENVIRONMENT
# ============================================================

RUN python3 -m venv /opt/venv

ENV PATH="/opt/venv/bin:/usr/local/bin:$PATH"
ENV PYTHON_BIN="/opt/venv/bin/python"
ENV YT_DLP_PATH="/opt/venv/bin/yt-dlp"
ENV DENO_DIR="/tmp/deno"
ENV NODE_ENV=production

# ============================================================
# INSTALL NODE DEPENDENCIES
# ============================================================

COPY package*.json ./

RUN npm install --omit=dev

# ============================================================
# INSTALL YT-DLP + EJS JAVASCRIPT CHALLENGE SUPPORT
# ============================================================

COPY requirements.txt ./

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir --upgrade \
    "yt-dlp[default]" \
    yt-dlp-ejs

# ============================================================
# VERIFY INSTALLATIONS
# ============================================================

RUN echo "===== YT-DLP VERSION =====" && \
    /opt/venv/bin/yt-dlp --version && \
    echo "===== YT-DLP LOCATION =====" && \
    which yt-dlp && \
    echo "===== DENO VERSION =====" && \
    deno --version && \
    echo "===== FFMPEG VERSION =====" && \
    ffmpeg -version | head -n 1 && \
    echo "===== NODE VERSION =====" && \
    node --version && \
    echo "===== PYTHON VERSION =====" && \
    python --version

# ============================================================
# COPY APPLICATION
# ============================================================

COPY . .

# ============================================================
# START APPLICATION
# ============================================================

EXPOSE 10000

CMD ["npm", "start"]
