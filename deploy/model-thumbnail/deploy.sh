#!/bin/bash
# Create or update the function that draws model covers. Uses the caller's aliyun CLI identity.
#
#   MODEL_THUMBNAIL_TOKEN_FILE=/private/token CODE_BUCKET=<private bucket in the same region> \
#     bash deploy/model-thumbnail/deploy.sh
#
# Without MODEL_THUMBNAIL_TOKEN_FILE an update keeps the current settings and only replaces the code.
# Needs Docker and the installed node_modules. Run it again after changing the renderer, three or playwright-core.
set -euo pipefail
cd "$(dirname "$0")/../.."
REGION=${REGION:-cn-shanghai}
NAME=${NAME:-spatial-memory-model-thumbnail}
MAX_INSTANCES=${MAX_INSTANCES:-3}
: "${CODE_BUCKET:?set CODE_BUCKET}"

umask 077
work=$(mktemp -d)
object="ops/deploy/$NAME-$(openssl rand -hex 8)/code.zip"
cleanup() {
  rm -rf "$work"
  aliyun oss rm "oss://$CODE_BUCKET/$object" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# The bundled server and the few files it reads at run time, at the same relative paths.
app=$work/app
mkdir -p "$app"/{lib/upload,node_modules/three/{build,examples/jsm/{loaders,utils,environments,libs/draco}}}
npx esbuild deploy/model-thumbnail/index.ts --bundle --platform=node --target=node22 --format=cjs \
  --conditions=react-server --external:playwright-core --log-level=warning --outfile="$app/server.cjs"
cp lib/upload/model-thumbnail-renderer.mjs "$app/lib/upload/"
cp -R node_modules/playwright-core "$app/node_modules/"
cp node_modules/three/build/three.{module,core}.js "$app/node_modules/three/build/"
for path in loaders utils environments libs/meshopt_decoder.module.js libs/draco/gltf; do
  cp -R "node_modules/three/examples/jsm/$path" "$app/node_modules/three/examples/jsm/$(dirname "$path")/"
done
cp deploy/model-thumbnail/start.sh "$app/"
chmod -R a+rX "$app"
docker build -q --platform linux/amd64 -t "$NAME-code" -f deploy/model-thumbnail/Dockerfile "$app" >/dev/null
[ -z "${BUILD_ONLY:-}" ] || exit 0

mkdir "$work/code"
docker run --rm --platform linux/amd64 "$NAME-code" tar -C /code -cf - . | tar -C "$work/code" -xf -
(cd "$work/code" && zip -qry ../code.zip .)
aliyun oss cp "$work/code.zip" "oss://$CODE_BUCKET/$object" >/dev/null

export REGION NAME CODE_BUCKET object
export VERSION=${VERSION:-$(git describe --always --dirty)}
fc() { aliyun fc "$@" --region "$REGION"; }
exists=$(fc ListFunctions --prefix "$NAME" --limit 100 |
  python3 -c 'import json,os,sys; print(int(any(f["functionName"] == os.environ["NAME"] for f in json.load(sys.stdin)["functions"])))')
if [ "$exists" = 0 ] && [ -z "${MODEL_THUMBNAIL_TOKEN_FILE:-}" ]; then
  echo "Set MODEL_THUMBNAIL_TOKEN_FILE to create $NAME" >&2
  exit 1
fi

python3 - > "$work/function.json" <<'PY'
import json, os
env = os.environ
body = {
    "description": "Private model cover renderer, web " + env["VERSION"],
    "code": {"ossBucketName": env["CODE_BUCKET"], "ossObjectName": env["object"]},
}
if path := env.get("MODEL_THUMBNAIL_TOKEN_FILE"):
    body |= {
        "functionName": env["NAME"], "runtime": "custom.debian12", "handler": "index.handler",
        # One browser per instance. The renderer itself gives up after 90 seconds.
        "cpu": float(env.get("CPU", 2)), "memorySize": int(env.get("MEMORY", 2048)), "diskSize": 512,
        "instanceConcurrency": 1, "timeout": 120,
        "customRuntimeConfig": {"command": ["bash", "/code/start.sh"], "port": 9000},
        "environmentVariables": {"MODEL_THUMBNAIL_TOKEN": open(path).read().strip()},
    }
print(json.dumps(body))
PY

# The replies contain the settings, so only errors are shown.
quiet() { "$@" > "$work/reply" 2>&1 || { grep -oE '"(message|error_code)": ?"[^"]*"' "$work/reply" >&2; exit 1; }; }
if [ "$exists" = 0 ]; then
  quiet fc CreateFunction --body "$(cat "$work/function.json")"
else
  quiet fc UpdateFunction --functionName "$NAME" --body "$(cat "$work/function.json")"
fi
# Limits the bill. The queue asks for one cover at a time and retries a refused request.
quiet fc PutConcurrencyConfig --functionName "$NAME" --body "{\"reservedConcurrency\":$MAX_INSTANCES}"
if ! fc GetTrigger --functionName "$NAME" --triggerName http > "$work/trigger" 2>/dev/null; then
  # No public address. The server reaches the function over the region's internal network.
  quiet fc CreateTrigger --functionName "$NAME" --body '{"triggerName":"http","triggerType":"http","triggerConfig":"{\"authType\":\"anonymous\",\"methods\":[\"GET\",\"POST\"],\"disableURLInternet\":true}"}'
  fc GetTrigger --functionName "$NAME" --triggerName http > "$work/trigger"
fi
python3 -c 'import json,sys; print("MODEL_THUMBNAIL_URL=" + json.load(open(sys.argv[1]))["httpTrigger"]["urlIntranet"])' "$work/trigger"
