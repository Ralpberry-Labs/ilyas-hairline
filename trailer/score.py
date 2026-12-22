import math
import wave
from pathlib import Path
import numpy as np

rate = 44100
length = 465 / 24
mix = np.zeros((int(rate * length), 2), dtype=np.float64)
rng = np.random.default_rng(91)

def put(time, tone, pan=0.):
    start = int(time * rate)
    end = min(start + len(tone), len(mix))
    mix[start:end] += tone[:end-start, None] * np.array([np.sqrt((1-pan)/2), np.sqrt((1+pan)/2)])

def pluck(time, pitch, gain, duration, pan=0.):
    t = np.arange(int(rate * duration)) / rate
    f = 440 * 2 ** ((pitch - 69) / 12)
    tone = np.sin(2*np.pi*f*t + .42*np.sin(2*np.pi*f*2*t)*np.exp(-8*t))
    env = np.minimum(t * 200, 1) * np.exp(-4.5*t)
    put(time, tone * env * gain, pan)

beat = .471
chords = [(45,52,55,59), (43,50,54,57), (41,48,52,55), (40,47,50,56)]
for i in range(41):
    t = .12 + i * beat
    if t > length - .8: break
    chord = chords[(i//4) % len(chords)]
    if i%2==0: pluck(t, chord[0]-12, .235, .49, -.06)
    pluck(t, chord[1+i%3]+12, .115, .52, -.24 if i%2 else .21)
    if i%4 in (1,3): pluck(t+.237,chord[2]+24,.074,.35,.39)
    tt = np.arange(int(rate*.145))/rate
    kick = np.sin(2*np.pi*(52*tt+7.5*(1-np.exp(-24*tt))))*np.exp(-34*tt)
    if i % 2 == 0: put(t, (.1 if i%4 else .15)*kick)
    short = np.arange(1400)/rate
    noise = np.diff(rng.normal(size=1401)) * np.exp(-119*short) * .024
    put(t+.236,noise,.26)
for at in (68/24,153/24,197/24,241/24,319/24,381/24):
    pluck(at, 72, .095,.38)
    pluck(at+.045,79,.052,.35,.3)
# Razor hum follows the first screen-recorded stroke.
t = np.arange(int(rate*2.32))/rate
pulse = (.57+.43*np.sin(2*np.pi*7.5*t)**2)
envelope = np.minimum(1,t/.18)*np.minimum(1,(2.32-t)/.21)
buzz = (np.sin(2*np.pi*137*t)+.51*np.sin(2*np.pi*274*t)+.18*np.sin(2*np.pi*548*t))
put(3.24,buzz*pulse*envelope*.045,.15)
for when in (10.84,11.15,11.46,11.78,12.1):
    click = np.arange(2650)/rate
    put(when, .035*np.diff(rng.normal(size=2651))*np.exp(-63*click)+np.sin(2*np.pi*1900*click)*.05*np.exp(-98*click), .2)
end = np.linspace(0,1,len(mix))
mix *= np.minimum(1,np.minimum(end*30,(1-end)*16))[:,None]
with wave.open(str(Path('public')/'score.wav'),'wb') as file:
    file.setnchannels(2);file.setsampwidth(2);file.setframerate(rate)
    file.writeframes((np.clip(mix,-1,1)*32767).astype('<i2').tobytes())
