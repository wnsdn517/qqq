@echo off
rem Local web preview with the same clean URLs GitHub Pages uses.
rem   http://localhost:8000/          home
rem   http://localhost:8000/quoridor/  game (also /quoridor.html)
node "%~dp0tools\serve.mjs" %*
