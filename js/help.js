"use strict";
/* Short control descriptions, summarised from the GP-50 manual (firmware V1.0.5). */
window.ControlHelp = (() => {
  const all = {
    VOL: "Output level of this effect.", Volume: "Output level of this effect.", Gain: "How much drive or boost. Higher is more distorted or louder.",
    "Gain 1": "Gain of the first channel.", "Gain 2": "Gain of the second channel.", "Tone 1": "Tone of the first channel.", "Tone 2": "Tone of the second channel.",
    Tone: "Overall tone, darker to brighter.", "Tone Cut": "Cuts highs. Works counterclockwise.", Filter: "Tone control that works counterclockwise.",
    Bass: "Amount of low end.", Middle: "Amount of midrange.", Treble: "Amount of high end.", PRES: "Headroom (presence) control.",
    Bright: "Extra brightness on or off.", Edge: "Character of the highs and high mids.", Char: "Cool (less gain) or Hot (more gain).", MidFreq: "Which frequency the Middle control works on.",
    Balance: "Blend of the tone control. 0 turns it off.", "EQ Freq": "Centre frequency of the EQ.", "EQ Q": "How wide the EQ band is.", "EQ Gain": "Boost or cut. 50 is neutral.",
    THRE: "Level where the noise gate acts. Higher removes more noise but can cut off quiet notes.",
    Sustain: "Amount of compression.", Attack: "How soon the compressor starts to act.", Clip: "Input sensitivity.", "+3dB": "Raises the minimum boost from 0 to 3 dB.",
    Body: "Body resonance (low end) of the acoustic sound.", Top: "Upper harmonics of the acoustic sound.", Mode: "Switches between sound characters.",
    Sense: "How strongly your playing triggers the filter.", Range: "Frequency range of the wah or filter.", Q: "Sharpness of the filter.",
    Mix: "Balance between dry and effected signal.", Depth: "How strong the modulation is.", Rate: "Speed of the effect.", Sync: "Follow the tap tempo.",
    Low: "Volume or lower limit of the low part (depends on the effect).", High: "Volume or upper limit of the high part (depends on the effect).",
    Dry: "Level of your unprocessed signal.", "H-VOL": "Volume of the high pitch.", "L-VOL": "Volume of the low pitch.", Detune: "Detune amount, from -50 to +50 cents.",
    Wet: "Level of the effected signal.", Blend: "Balance between dry and overdriven signal.", Fuzz: "Amount of fuzz.", "P.Delay": "Pre-delay time of the flanger.",
    "F.Back": "Feedback: how much is fed back. Higher means more repeats or intensity.", Feedback: "How much is fed back. Higher means more repeats.", Bias: "Offset of the tremolo waveform.",
    Position: "Pedal position, like rocking a treadle.", Time: "Time between echoes.", Trail: "Let the tail ring out when the effect is switched off.",
    "S-Depth": "Depth of the sweeping filter.", "S-Rate": "Speed of the sweeping filter.", "S-Sync": "Sweep speed follows tap tempo.", "D-Sync": "Delay time follows tap tempo.",
    "R-Mix": "Amount of ring modulation.", Freq: "Ring modulator frequency.", Decay: "How long the reverb lasts.", Damp: "Tames the high end of the reverb tail.", Mod: "Amount of modulation on the reverb.",
  };
  return (name) => all[name] || (/Hz$/.test(name) ? `Boost or cut around ${name}.` : "");
})();
