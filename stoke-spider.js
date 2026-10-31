const DISPLAY_MAX_CM = {
  season: 750,
  recent7d: 100,
  depth: 250
};

const forecastMax = hours => {
  if (hours <= 24) return 40;
  if (hours <= 48) return 60;
  if (hours <= 72) return 75;
  return 125;
};

const ratio = (value, maximum) => Number.isFinite(value)
  ? Math.min(1, Math.max(0, value / maximum))
  : null;

export function stokeSpiderAxes(values, forecastHours) {
  return [
    { id: 'season', ratio: ratio(values.seasonSnowCm, DISPLAY_MAX_CM.season) },
    { id: 'forecast', ratio: ratio(values.forecastSnowCm, forecastMax(forecastHours)) },
    { id: 'depth', ratio: ratio(values.snowDepthCm, DISPLAY_MAX_CM.depth) },
    { id: 'recent7d', ratio: ratio(values.recent7dCm, DISPLAY_MAX_CM.recent7d) }
  ];
}

export function spiderPoints(axes, center = 150, radius = 115) {
  return axes.map((axis, index) => {
    const angle = -Math.PI / 2 + index * Math.PI * 2 / axes.length;
    const distance = radius * (axis.ratio ?? 0);
    return {
      id: axis.id,
      x: center + Math.cos(angle) * distance,
      y: center + Math.sin(angle) * distance,
      available: axis.ratio !== null
    };
  });
}
