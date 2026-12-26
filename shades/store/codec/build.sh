#!/bin/sh
# Makes codec.wasm from codec.c, libopus and miniaudio. Only needed when codec.c changes.
#   build.sh ZIG OPUS_FOLDER MINIAUDIO_FOLDER        (made with zig 0.17.1, opus 1.4 and miniaudio 0.11.26)
set -e
zig=$1; opus=$2; ma=$3; here=$(cd "$(dirname "$0")" && pwd)
list() { sed -e ':a' -e '/\\$/N; s/\\\n//; ta' "$opus/$1" | sed -n "s/^$2 *= *//p" | tr ' \t' '\n\n' | grep '\.c$' | sed "s#^#$opus/#"; }
"$zig" cc -target wasm32-wasi -mexec-model=reactor -Os -s -DNDEBUG -DOPUS_BUILD -DVAR_ARRAYS -DHAVE_LRINT -DHAVE_LRINTF -DPACKAGE_VERSION='"1.4"' \
  -I"$opus/include" -I"$opus/celt" -I"$opus/silk" -I"$opus/silk/float" -I"$opus/src" -I"$ma" -Wl,--gc-sections -Wl,-z,stack-size=1048576 \
  -o "$here/codec.wasm" "$here/codec.c" $(list opus_sources.mk OPUS_SOURCES) $(list opus_sources.mk OPUS_SOURCES_FLOAT) \
  $(list celt_sources.mk CELT_SOURCES) $(list silk_sources.mk SILK_SOURCES) $(list silk_sources.mk SILK_SOURCES_FLOAT)
