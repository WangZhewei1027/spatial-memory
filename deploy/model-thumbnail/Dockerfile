# Collects Node.js, Chromium and its libraries for the custom.debian12 runtime of Function Compute.
# Debian 12 matches that runtime. Built by deploy.sh, whose build context holds only the bundled app.
FROM node:22-bookworm-slim AS runtime
COPY node_modules/playwright-core /tmp/playwright-core
ENV PLAYWRIGHT_BROWSERS_PATH=/out/browsers
RUN apt-get update && node /tmp/playwright-core/cli.js install --with-deps --only-shell chromium && \
    mkdir -p /out/bin /out/lib /out/fonts && cp /usr/local/bin/node /out/bin/ && \
    # NSS opens these by name at run time, so ldd does not list them.
    cp -L /usr/lib/x86_64-linux-gnu/libsoftokn3.so /usr/lib/x86_64-linux-gnu/libfreebl3.so \
      /usr/lib/x86_64-linux-gnu/libfreeblpriv3.so /usr/lib/x86_64-linux-gnu/libnssckbi.so /out/lib/ && \
    { find /out -type f \( -name '*.so*' -o -perm -u+x \) -exec ldd {} + 2>/dev/null || true; } | \
      awk '/=> \/(usr\/)?lib/{print $3}' | sort -u | \
      grep -vE '/(libc|libm|libpthread|libdl|librt|libutil)\.so' | xargs -I{} cp -L {} /out/lib/ && \
    printf '<?xml version="1.0"?><fontconfig><cachedir>/tmp/fontconfig</cachedir></fontconfig>' > /out/fonts/fonts.conf

# A clean Debian 12 proves that nothing outside /code is needed.
FROM debian:12-slim
COPY --from=runtime /out /code
COPY . /code/app
COPY start.sh /code/start.sh
