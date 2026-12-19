# Transcribes one recording into compact English text (faster-whisper, on this PC).
# Use: python tx.py <video file or https link> <output .txt>
# A link is read straight by ffmpeg (audio only, no video saved to disk), so download and decoding overlap.
# Output is kept short for whoever writes the report: a time mark only every 2 minutes, repeated lines and
# bare fillers ("Okay.", "Yes ma'am.") dropped.
import os, re, sys, subprocess
import numpy as np
# CUDA libraries installed with pip (nvidia-cublas-cu12, nvidia-cudnn-cu12) live in site-packages/nvidia/*/bin
try:
    import nvidia
    for base in nvidia.__path__:
        for sub in ('cublas', 'cudnn', 'cuda_nvrtc'):
            d = os.path.join(base, sub, 'bin')
            if os.path.isdir(d):
                os.add_dll_directory(d)
                os.environ['PATH'] = d + os.pathsep + os.environ.get('PATH', '')
except Exception:
    pass
os.environ.setdefault('HF_HUB_DISABLE_SYMLINKS_WARNING', '1')
from faster_whisper import WhisperModel

src, out = sys.argv[1], sys.argv[2]
cmd = ['ffmpeg', '-loglevel', 'error']
if src.startswith('http'):
    cmd += ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '10']
cmd += ['-i', src, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']
raw = subprocess.run(cmd, check=True, capture_output=True).stdout
audio = np.frombuffer(raw, dtype=np.float32)
if audio.size < 16000 * 5:
    raise SystemExit('No audio in the recording.')

def model():
    # the graphics card when its CUDA libraries are installed, otherwise every CPU core
    try:
        return WhisperModel('small', device='cuda', compute_type='float16'), 'cuda'
    except Exception:
        return WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=os.cpu_count() or 4), 'cpu'

m, dev = model()
try:
    segs, info = m.transcribe(audio, vad_filter=True, beam_size=1, task='translate', condition_on_previous_text=False)
    segs = list(segs)
except Exception:
    if dev != 'cuda':
        raise
    m = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=os.cpu_count() or 4)
    segs = list(m.transcribe(audio, vad_filter=True, beam_size=1, task='translate', condition_on_previous_text=False)[0])

FILLER = re.compile(r"^(ok(ay)?|yes|yeah|yep|no|hmm+|right|sure|fine|done|hello|hi|bye|thank you|thanks|good)( (ma'?am|sir|mom|dear))?[.!?,]*$", re.I)
lines, last, mark = [], '', -120
for s in segs:
    t = s.text.strip()
    if not t or t == last or FILLER.match(t):
        continue
    last = t
    if s.start - mark >= 120:
        mark = s.start
        lines.append(f'\n[{int(s.start // 60)} min]')
    lines.append(t)
with open(out, 'w', encoding='utf8') as f:
    f.write(' '.join(lines).replace(' \n', '\n').strip() + '\n')
