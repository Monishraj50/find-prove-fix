# Finds Node.js 22 or newer on this machine. Nothing is changed, so the project under test keeps the version that it uses.
for node in "$(command -v node)" "$RUNNER_TOOL_CACHE"/node/*/*/bin/node "$RUNNER_TOOL_CACHE"/node/*/*/node.exe; do
  [ -x "$node" ] || continue
  version=$("$node" -p 'parseInt(process.versions.node)' 2>/dev/null) || continue
  if [ "$version" -ge 22 ]; then
    folder=$(dirname "$node")
    if command -v cygpath >/dev/null; then folder=$(cygpath -u "$folder"); fi # Windows, where a colon would end the folder in the list of folders
    echo "path=$node" >> "$GITHUB_OUTPUT"
    echo "folder=$folder" >> "$GITHUB_OUTPUT"
    exit 0
  fi
done
echo "Node.js 22 is not on this machine, so it is fetched"
