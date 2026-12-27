// The chosen sidekick: the LED matrix dither blob, without the drips, with the agent layer on top.
Roamie.register(Roamie.ditherKit({
  id: 'sidekick', label: 'Sidekick', matrix: true, pixel: 1.3, glow: 0.55, speed: 80,
  pal: [[16, 20, 26], [40, 89, 90], [69, 172, 166], [103, 211, 205], [234, 250, 249]],
  plugin: (kit) => Roamie.agentPlugin?.(kit) ?? null,
}));
