FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      xz-utils libx11-6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libice6 libgl1 libegl1 libglu1-mesa \
    && rm -rf /var/lib/apt/lists/*
COPY docker/cache/blender-4.5.10-linux-x64.tar.xz /tmp/blender.tar.xz
RUN mkdir -p /opt/blender && tar -xJf /tmp/blender.tar.xz -C /opt/blender --strip-components=1 && rm /tmp/blender.tar.xz
ENV ARENA_BLENDER=/opt/blender/blender PYTHONHASHSEED=0
RUN corepack enable
WORKDIR /arena
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
RUN NODE_USE_ENV_PROXY=1 pnpm install --frozen-lockfile --filter @arena/bake... --filter @arena/agent-kit...
USER node
