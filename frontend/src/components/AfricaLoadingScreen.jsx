export default function AfricaLoadingScreen() {
  const latitudeLines = Array.from({ length: 21 }, (_, index) => {
    const y = 34 + index * 19;
    const normalizedY = (y - 262) / 224;
    const halfWidth = 104 * Math.sqrt(Math.max(0, 1 - normalizedY ** 2));
    return { y, x1: 180 - halfWidth, x2: 180 + halfWidth };
  });

  return (
    <main className="africa-loading-screen" role="status" aria-live="polite" aria-label="Loading FKAMS">
      <div className="africa-loading-globe">
        <svg className="africa-loading-map" viewBox="0 0 360 540" aria-hidden="true">
          <defs>
            <pattern id="africa-dots" width="6" height="7" patternUnits="userSpaceOnUse">
              <path d="M1 2h3" stroke="#f3f0dc" strokeOpacity=".9" strokeWidth="1.5" />
            </pattern>
            <clipPath id="africa-sphere-clip">
              <ellipse cx="180" cy="262" rx="104" ry="224" />
            </clipPath>
            <clipPath id="africa-continent-clip">
              <path d="m148 133 24-12 25 7 19 16 13 24 18 17 12 30 13 19-5 24 13 26-9 21 4 27-17 25-12 39-15 26-13 40-12 27-13-13-7-31-12-22-6-30-14-22-8-29-20-17-5-25-17-20 7-21-2-24 15-17 3-25 18-11 10-17z" />
            </clipPath>
          </defs>
          <ellipse className="africa-globe-shade" cx="180" cy="262" rx="104" ry="224" />
          <g className="africa-globe-grid" clipPath="url(#africa-sphere-clip)">
            {latitudeLines.map(({ y, x1, x2 }) => (
              <path key={y} d={`M${x1} ${y}H${x2}`} />
            ))}
            <ellipse cx="180" cy="262" rx="33" ry="224" />
            <ellipse cx="180" cy="262" rx="69" ry="224" />
            <ellipse cx="180" cy="262" rx="91" ry="224" />
            <path d="M76 262h208M84 206h192M84 318h192" />
          </g>
          <g clipPath="url(#africa-continent-clip)">
            <path className="africa-globe-land" d="m148 133 24-12 25 7 19 16 13 24 18 17 12 30 13 19-5 24 13 26-9 21 4 27-17 25-12 39-15 26-13 40-12 27-13-13-7-31-12-22-6-30-14-22-8-29-20-17-5-25-17-20 7-21-2-24 15-17 3-25 18-11 10-17z" />
            <g className="africa-globe-land-lines">
              {latitudeLines.map(({ y, x1, x2 }) => (
                <path key={y} d={`M${x1 - 20} ${y}H${x2 + 20}`} />
              ))}
            </g>
          </g>
          <g className="africa-globe-markers">
            <path d="M184 278v26m0-26h18v10h-18m0 6h18v10h-18" />
            <path d="M177 333v25m0-25h17v9h-17m0 7h17v9h-17" />
            <path d="M184 383v23m0-23h16v8h-16m0 7h16v8h-16" />
          </g>
          <ellipse className="africa-globe-edge" cx="180" cy="262" rx="104" ry="224" />
        </svg>
        <span className="africa-globe-orbit" aria-hidden="true" />
      </div>
      <span className="africa-loading-copy">LOADING</span>
      <span className="africa-loading-dots" aria-hidden="true"><i /><i /><i /></span>
    </main>
  );
}
