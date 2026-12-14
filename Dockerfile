FROM oven/bun:1.4.2 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY basalt.json tsconfig.json ./
COPY scripts scripts
RUN bun scripts/install-basalt.ts /out/basalt
COPY src src
RUN bun build src/main.ts --compile --minify --outfile /out/basalt-cdc

FROM gcr.io/distroless/base-debian13:nonroot
COPY --from=build /out/ /usr/local/bin/
EXPOSE 9100
ENTRYPOINT ["/usr/local/bin/basalt-cdc"]
