#!/bin/sh
# Runs a command with Java on the PATH. The Firebase emulators need Java, and Homebrew's
# openjdk is not on the PATH by default. Used by `npm run emulators` and `npm run test:rules`.
set -e

if ! java -version >/dev/null 2>&1; then
  for dir in /opt/homebrew/opt/openjdk /usr/local/opt/openjdk; do
    if [ -x "$dir/bin/java" ]; then
      export JAVA_HOME="$dir"
      export PATH="$dir/bin:$PATH"
      break
    fi
  done
fi
if ! java -version >/dev/null 2>&1; then
  echo "Java is needed for the Firebase emulators. Install it with: brew install openjdk" >&2
  exit 1
fi

exec "$@"
