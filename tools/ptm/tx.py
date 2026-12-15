# Transcribes one recording into English text with timestamps (faster-whisper, on this PC).
# Use: python tx.py <video file> <output .txt>
import sys, subprocess
import numpy as np
from faster_whisper import WhisperModel

src, out = sys.argv[1], sys.argv[2]
raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], check=True, capture_output=True).stdout
audio = np.frombuffer(raw, dtype=np.float32)
model = WhisperModel('small', device='cpu', compute_type='int8')
segs, info = model.transcribe(audio, vad_filter=True, beam_size=1, task='translate')
with open(out, 'w', encoding='utf8') as f:
    for s in segs:
        f.write(f'[{int(s.start // 60)}:{int(s.start % 60):02d}] {s.text.strip()}\n')
