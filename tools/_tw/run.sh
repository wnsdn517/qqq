for k in K L M N O; do echo "== $k"; node tools/tower-arena.mjs 60 0.2 hard hard2 web/tower.html tools/_tw/$k.html | sed -n 2p; done
