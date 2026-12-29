#!/bin/sh
# Her yayından önce çalıştırın: telefonlar yeni sürümü buradan anlar.
v=$(date -u +%Y%m%d%H%M%S)
sed -i.yedek -E "s/^const SURUM = '[^']*'/const SURUM = '$v'/" uygulama.js
sed -i.yedek -E "s/(stil\.css|kitap\.js|uygulama\.js)\?s=[0-9]+/\1?s=$v/" index.html
rm -f ./*.yedek
printf '{ "surum": "%s" }\n' "$v" > surum.json
echo "$v"
