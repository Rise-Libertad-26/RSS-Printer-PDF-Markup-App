export function HeroSlogan() {
  return (
    <svg
      className="hero-slogan"
      viewBox="0 0 560 168"
      role="img"
      aria-label="Solutions not problems"
    >
      <defs>
        <filter id="rss-slogan-distress" x="-4%" y="-8%" width="108%" height="116%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="1.05"
            numOctaves="3"
            seed="4"
            result="noise"
          />
          <feColorMatrix in="noise" type="luminanceToAlpha" result="lum" />
          <feComponentTransfer in="lum" result="wear">
            <feFuncA type="linear" slope="1.2" intercept="0.22" />
          </feComponentTransfer>
          <feComposite in="SourceGraphic" in2="wear" operator="in" result="worn" />
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.035"
            numOctaves="1"
            seed="2"
            result="grain"
          />
          <feDisplacementMap
            in="worn"
            in2="grain"
            scale="0.55"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
      <g filter="url(#rss-slogan-distress)">
        <text
          x="280"
          y="72"
          textAnchor="middle"
          fill="#6FCCDB"
          fontFamily="var(--font-archivo-black), 'Archivo Black', Impact, sans-serif"
          fontSize="72"
          letterSpacing="1.5"
        >
          SOLUTIONS
        </text>
        <text
          x="280"
          y="142"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="var(--font-archivo-black), 'Archivo Black', Impact, sans-serif"
          fontSize="58"
          letterSpacing="1.2"
        >
          NOT PROBLEMS
        </text>
      </g>
    </svg>
  );
}
