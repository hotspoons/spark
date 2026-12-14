#!/bin/sh
# Rebuilds the stand-in demo media in ../ from nothing but ffmpeg and node.
# FFMPEG defaults to `ffmpeg` on PATH (e.g. FFMPEG=$(npx -y ffmpeg-static) sh make-assets.sh).
set -e
cd "$(dirname "$0")/.."
FF=${FFMPEG:-ffmpeg}
Q="-hide_banner -loglevel error -y"

# Poster image: a dusk gradient (PNG).
$FF $Q -f lavfi -i "gradients=s=640x360:c0=0x1b1035:c1=0xff6a3d:c2=0xffc857:x0=0:y0=0:x1=640:y1=360:n=3:speed=0" \
  -frames:v 1 poster.png

# Video: a 5 second Mandelbrot dive (MP4, H.264).
$FF $Q -f lavfi -i "mandelbrot=s=480x270:rate=24:start_scale=3:end_scale=0.05:end_pts=120:outer=normalized_iteration_count" \
  -t 5 -c:v libx264 -pix_fmt yuv420p -crf 30 -preset slow -movflags +faststart clip.mp4

# Animated GIF: frames taken from the MP4, palette-optimised, 2 seconds looping.
$FF $Q -ss 2 -t 2 -i clip.mp4 -vf "fps=10,scale=200:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=48[p];[b][p]paletteuse" \
  -loop 0 loop.gif

# Audio: a 6 second plucked arpeggio over a soft bass (MP3).
$FF $Q -f lavfi -i "aevalsrc='0.35*sin(2*PI*t*220*pow(2,mod(floor(t*4)*7,24)/12))*exp(-mod(t,0.25)*10)+0.15*sin(2*PI*t*110)*(1-exp(-t*3))*exp(-max(t-5,0)*4)':s=44100:d=6" \
  -c:a libmp3lame -b:a 96k jingle.mp3

# Tiny versions for the inline (base64) demos: a 96×54 PNG and a 64×36, 1 second, 16-colour GIF.
$FF $Q -i poster.png -vf "scale=96:54:flags=lanczos" tiny.png
$FF $Q -ss 1 -t 1 -i clip.mp4 -vf "fps=8,scale=64:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=16[p];[b][p]paletteuse" -loop 0 tiny.gif

# 3-D model: a faceted crystal (GLB).
node src/make-glb.mjs crystal.glb
# A textured cube (embedded base-colour texture) for the GLB texture tests.
node src/make-textured-glb.mjs tiny.png textured.glb
ls -la poster.png clip.mp4 loop.gif jingle.mp3 crystal.glb tiny.png tiny.gif textured.glb
