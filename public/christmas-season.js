(() => {
  if (window.__sabiChristmasSeasonInstalled) return;
  window.__sabiChristmasSeasonInstalled = true;

  const style = document.createElement("style");
  style.id = "sabi-christmas-season-styles";
  style.textContent = `
    #sabi-christmas-layer {
      position: fixed; inset: 0; z-index: 9990; pointer-events: none;
      overflow: hidden; contain: strict;
    }
    #sabi-christmas-snow {
      position: absolute; inset: 0; width: 100%; height: 100%;
    }
    .sabi-snowflake {
      position: absolute; top: -24px; left: var(--left); width: var(--size);
      height: var(--size); border-radius: 50%; background: #fff;
      opacity: var(--opacity); filter: drop-shadow(0 0 4px #d9f2ff);
      animation: sabi-snow-fall var(--duration) linear var(--delay) infinite;
      will-change: transform;
    }
    @keyframes sabi-snow-fall {
      0% { transform: translate3d(0,-5vh,0) rotate(0); }
      50% { transform: translate3d(var(--drift),50vh,0) rotate(180deg); }
      100% { transform: translate3d(calc(var(--drift) * -.45),110vh,0) rotate(360deg); }
    }
    #sabi-christmas-corner {
      position: fixed; right: max(12px, env(safe-area-inset-right));
      bottom: max(12px, env(safe-area-inset-bottom)); width: 154px;
      z-index: 9991; pointer-events: none; text-align: center;
      filter: drop-shadow(0 5px 12px rgba(0,0,0,.2));
    }
    #sabi-christmas-corner svg { display:block; width:100%; height:auto; overflow:visible; }
    #sabi-christmas-greeting {
      display: inline-block; margin-top: -2px; padding: 6px 10px;
      border: 1px solid rgba(245,211,130,.85); border-radius: 999px;
      background: rgba(12,48,35,.94); color: #fff4d5;
      font: 700 10px/1.2 system-ui,sans-serif; letter-spacing: .035em;
      white-space: nowrap; box-shadow: 0 3px 12px rgba(0,0,0,.18);
    }
    @media (max-width: 600px) {
      #sabi-christmas-corner { width: 104px; right: 5px; bottom: max(7px, env(safe-area-inset-bottom)); }
      #sabi-christmas-greeting { font-size: 8px; padding: 5px 7px; }
      .sabi-snowflake { filter: drop-shadow(0 0 2px #d9f2ff); }
    }
    @media (prefers-reduced-motion: reduce) {
      .sabi-snowflake { animation-duration: 30s !important; }
    }
  `;
  document.head.appendChild(style);

  const layer = document.createElement("div");
  layer.id = "sabi-christmas-layer";
  layer.setAttribute("aria-hidden", "true");
  const snow = document.createElement("div");
  snow.id = "sabi-christmas-snow";
  for (let i = 0; i < 42; i++) {
    const flake = document.createElement("i");
    flake.className = "sabi-snowflake";
    flake.style.setProperty("--left", ((i * 37 + 11) % 100) + "%");
    flake.style.setProperty("--size", (3 + (i % 5) * 1.35) + "px");
    flake.style.setProperty("--opacity", (.42 + (i % 5) * .11).toFixed(2));
    flake.style.setProperty("--duration", (9 + (i % 9) * 1.7) + "s");
    flake.style.setProperty("--delay", (-((i * 1.73) % 23)) + "s");
    flake.style.setProperty("--drift", (((i % 7) - 3) * 24) + "px");
    snow.appendChild(flake);
  }
  layer.appendChild(snow);
  document.body.appendChild(layer);

  const corner = document.createElement("div");
  corner.id = "sabi-christmas-corner";
  corner.setAttribute("role", "img");
  corner.setAttribute("aria-label", "Decorated Christmas tree, falling snow, Merry Christmas and welcome 2027");
  corner.innerHTML = `
    <svg viewBox="0 0 180 218" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="sabiTreeGreen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#29965b"/><stop offset="1" stop-color="#07502f"/>
        </linearGradient>
        <linearGradient id="sabiGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff2a6"/><stop offset="1" stop-color="#d69b28"/>
        </linearGradient>
      </defs>
      <path d="M90 5 L96 20 L112 21 L100 32 L104 48 L90 39 L76 48 L80 32 L68 21 L84 20 Z" fill="url(#sabiGold)" stroke="#fff2b4" stroke-width="1.5"/>
      <path d="M90 39 L43 91 L61 88 L29 129 L54 125 L17 171 Q90 184 163 171 L126 125 L151 129 L119 88 L137 91 Z" fill="url(#sabiTreeGreen)" stroke="#b8e3bd" stroke-width="2"/>
      <path d="M90 54 L59 91 L75 87 L47 125 L69 120 L39 161 Q90 169 141 161 L111 120 L133 125 L105 87 L121 91 Z" fill="none" stroke="#8bd49b" stroke-width="2" opacity=".6"/>
      <path d="M80 169 H100 V197 H80 Z" fill="#85512e"/>
      <path d="M80 179 H100 M80 189 H100" stroke="#d59a58" stroke-width="2"/>
      <path d="M57 93 Q90 112 123 93 M43 128 Q90 151 137 128 M29 160 Q90 181 151 160" fill="none" stroke="#f5d98a" stroke-width="2.5" stroke-linecap="round"/>
      <g stroke="#fff3c4" stroke-width="1.5">
        <circle cx="78" cy="76" r="5" fill="#e74747"/><circle cx="108" cy="101" r="5" fill="#f5cf4b"/>
        <circle cx="62" cy="119" r="5" fill="#e74747"/><circle cx="91" cy="126" r="5" fill="#4eb7ed"/>
        <circle cx="119" cy="139" r="5" fill="#e74747"/><circle cx="77" cy="151" r="5" fill="#f5cf4b"/>
        <circle cx="99" cy="164" r="5" fill="#4eb7ed"/>
      </g>
      <g fill="#fff4cf"><circle cx="90" cy="60" r="2.5"/><circle cx="49" cy="139" r="2"/><circle cx="132" cy="112" r="2"/><circle cx="105" cy="82" r="2"/></g>
      <g>
        <path d="M25 184 H57 V207 H25 Z" fill="#b52d37" stroke="#f3d48b" stroke-width="2"/>
        <path d="M41 184 V207 M25 194 H57" stroke="#f3d48b" stroke-width="4"/>
        <path d="M119 188 H153 V211 H119 Z" fill="#f0c65b" stroke="#fff0bd" stroke-width="2"/>
        <path d="M136 188 V211 M119 198 H153" stroke="#a52e37" stroke-width="4"/>
        <path d="M35 184 Q28 174 39 175 Q46 176 41 184 M41 184 Q48 172 54 177 Q58 183 41 184" fill="none" stroke="#f3d48b" stroke-width="3"/>
        <path d="M129 188 Q122 178 133 179 Q140 180 136 188 M136 188 Q143 176 149 181 Q153 187 136 188" fill="none" stroke="#a52e37" stroke-width="3"/>
      </g>
      <ellipse cx="90" cy="210" rx="75" ry="4" fill="#d9eef5" opacity=".8"/>
    </svg>
    <span id="sabi-christmas-greeting">Merry Christmas · Welcome 2027</span>
  `;
  document.body.appendChild(corner);
})();
