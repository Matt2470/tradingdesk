// Portraits of the traders, drawn in SVG (no image files, works offline).
// Owner, 2026-11-29, with a reference sheet: "redesign them all; the kids must have these dimensions and style" (a squat
// satyr), "angel" (a griffin), "demon" (a red demon) and "hired demon" (a succubus).
//   The build of the reference: a huge boxy head (half the height) as wide as the body, no neck, a short square body with
//   a belt, very short legs, short arms hanging at the sides; thick dark outlines, flat colours with one shadow on the
//   right side, small dot eyes under one heavy scowl, a small mouth. Plain parchment behind.
//   Kids are new designs on the satyr template (wild hair, pointed ears, sideburns, tunic, cross-strap, studded belt,
//   wristbands, ragged fur shorts): Nico dark brown wild hair and a blue tunic, Lucas auburn shaggy hair and grey, Catalina
//   long wild red hair and green, Valeria a black topknot and black with crimson fur. A devil is a red demon (black curled
//   horns, pointed ears, a bat wing, a tail, gold and blue belt); a hired devil is a succubus (lilac skin, white ponytail,
//   red horns, a gold tiara, a black bat wing); an angel is a griffin (white feathered head, hooked yellow beak, a tan
//   wing, gold loincloth, orange talons). A recruit is a new kid in the seat's colours. A picture in web/portraits/ (stocks-bull.png,
//   crypto-bear-evil.png, stocks-bull-2.webp, ...) is used instead of the drawing.
(() => {
  const INK = "#2A1A10";
  // New kids built on the reference satyr (owner, 2026-11-29: "use the satyr as the template and make new kid designs from
  // it, not from your original pictures"): wild spiky hair, pointed ears, sideburn tufts, a sleeveless tunic under a
  // leather cross-strap, a studded belt, leather wristbands, ragged fur shorts and leather foot wraps.
  const SEATS = {
    "stocks-bull": { skin: "#F2BC92", hair: "#4A2A18", style: "wild", main: "#2F6FD0", fur: "#7A4A2A", accent: "#F2C14E", brows: "bold", mouth: "grin" },
    "stocks-bear": { skin: "#F3CBA8", hair: "#B8642E", style: "shaggy", main: "#7A7F87", fur: "#5A3A26", accent: "#C0392B", brows: "grumpy", mouth: "frown" },
    "crypto-bull": { skin: "#E2A47A", hair: "#D2471C", style: "wildlong", main: "#2E8B57", fur: "#8A5A30", accent: "#F2C14E", brows: "soft", mouth: "smile", freckles: true },
    "crypto-bear": { skin: "#F4D6BC", hair: "#1C1A20", style: "topknot", main: "#26242C", fur: "#5E1E28", accent: "#C8283C", brows: "sharp", mouth: "flat" },
  };
  const SKINS = ["#F4D6BC", "#F0B98E", "#DDA27A", "#B97D55", "#8E5B3C", "#6A4029"];
  const HAIRS = ["#17161C", "#3A2418", "#5A3520", "#C2461F", "#D9A441", "#8A8F96"];
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
  const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)))); return "#" + c.map(v => v.toString(16).padStart(2, "0")).join(""); };
  const ol = (w = 5) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;

  function look(id, recruit, o) {
    if (!SEATS[id]) { const k = Object.keys(SEATS)[hash(id) % 4]; return look(k, 2 + (hash(id + "#") % 997), o); }
    let L = { ...SEATS[id], kind: "kid" };
    if (recruit > 1) {
      const h = hash(`${id}#${recruit}`);
      L = { ...L, skin: SKINS[h % SKINS.length], hair: HAIRS[(h >>> 3) % HAIRS.length], style: ["wild", "shaggy", "wildlong", "topknot"][(h >>> 6) % 4],
        fur: ["#7A4A2A", "#5A3A26", "#8A5A30", "#4A3A30"][(h >>> 9) % 4], mouth: ["grin", "smile", "flat", "frown"][(h >>> 12) % 4], brows: ["bold", "soft", "sharp", "grumpy"][(h >>> 14) % 4], freckles: (h >>> 16) % 3 === 0 };
    }
    const keep = "none"; L.extra = "none";
    if (o.evil && o.hired) return { ...L, kind: "succubus", skin: "#9D90B4", hair: "#EEEDF4", style: "ponytail", top: "succubus", main: "#2A1F2B", accent: "#D4A43A", legs: "#2A1F2B", shoe: "#8E1F2F", extra: keep, brows: "evil", mouth: "flat", freckles: false };
    if (o.evil) return { ...L, kind: "demon", skin: "#D9402F", hair: null, style: "none", top: "demon", main: "#D9402F", accent: "#D4A43A", legs: "#D9402F", shoe: "#B8331F", extra: keep, brows: "evil", mouth: "fang", freckles: false };
    if (o.angel) return { ...L, kind: "griffin", skin: "#F4F2EE", hair: null, style: "none", top: "griffin", main: "#F4F2EE", accent: "#D9A73A", legs: "#E99A3C", shoe: "#E99A3C", extra: keep, brows: "griffin", mouth: "beak", freckles: false };
    return L;
  }

  // ---- geometry of the reference build (viewBox 0 20 300 380): head 84..216 x 62..214, body 88..212 x 204..290 ----
  const HEAD = "M86 104 C86 74 108 62 150 62 C192 62 214 74 214 104 L216 176 C216 204 194 216 150 216 C106 216 84 204 84 176Z";

  function card(u) {
    return `<defs><radialGradient id="${u}bg" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#D2BD95"/><stop offset=".7" stop-color="#BFA67B"/><stop offset="1" stop-color="#8E7650"/></radialGradient>
      <filter id="${u}gr" x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="${hash(u) % 97}"/><feColorMatrix values="0 0 0 0 .3  0 0 0 0 .22  0 0 0 0 .12  0 0 0 .2 0"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>
      <rect y="20" width="300" height="380" fill="url(#${u}bg)"/><rect y="20" width="300" height="380" fill="#fff" filter="url(#${u}gr)"/>
      <ellipse cx="150" cy="352" rx="78" ry="10" fill="#3A2A18" opacity=".3"/>`;
  }

  // ---- behind: wings, tail, long hair ----
  function behind(L) {
    let s = "";
    if (L.kind === "demon" || L.kind === "succubus") { // one bat wing over the right shoulder, like the reference
      const m = L.kind === "demon" ? "#C8352A" : "#1E1A22", m2 = L.kind === "demon" ? "#3E6FB0" : "#3A3040";
      s += `<path d="M196 226 C214 196 246 178 276 184 C266 194 270 204 262 210 C270 218 266 230 254 230 C258 240 250 250 238 246 C234 256 222 258 212 252Z" fill="${m2}" ${ol(4)}/>
        <path d="M200 232 C222 214 246 200 270 190 M206 242 C226 230 244 222 258 222 M212 250 C226 244 236 242 244 244" stroke="${m}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    }
    if (L.kind === "demon") s += `<path d="M196 300 C226 312 240 294 234 276" fill="none" stroke="${INK}" stroke-width="13" stroke-linecap="round"/><path d="M196 300 C226 312 240 294 234 276" fill="none" stroke="#D9402F" stroke-width="6" stroke-linecap="round"/><path d="M226 262 L244 272 L236 286 L232 274Z" fill="#B8331F" ${ol(4)}/>`;
    if (L.kind === "griffin") s += `<path d="M198 222 C222 200 256 196 278 214 C264 216 270 228 258 230 C266 240 256 250 244 248 C246 260 232 266 222 260 C220 268 208 270 202 262Z" fill="#C99A62" ${ol(4)}/>
      <path d="M206 236 Q236 218 262 220 M210 248 Q232 238 248 240" stroke="#9E7444" stroke-width="3" fill="none"/>`;
    if (L.style === "long") s += `<path d="M82 120 C70 180 74 246 92 262 L122 252 L118 190 L182 190 L178 252 L208 262 C226 246 230 180 218 120Z" fill="${L.hair}" ${ol()}/>`;
    if (L.style === "ponytail") s += `<path d="M196 72 C236 62 252 96 240 136 C232 164 238 196 226 214 C222 186 214 164 218 138 C222 112 210 92 196 92Z" fill="${L.hair}" ${ol()}/>`;
    if (L.style === "curly") s += `<g fill="${L.hair}" ${ol(4)}>${[[84, 150], [80, 178], [216, 150], [220, 178]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="17"/>`).join("")}</g>`;
    return s;
  }

  // ---- the body: short and square, belt, very short legs, short arms at the sides ----
  function body(L, u) {
    const m = L.main, d = shade(m, -0.28), a = L.accent, skin = L.skin;
    if (L.kind === "kid") { // the satyr's outfit
      const fur = L.fur, skin2 = shade(skin, -0.12);
      const kl = `<path d="M122 296 L120 326 L146 326 L147 296Z M153 296 L154 326 L180 326 L178 296Z" fill="${skin}" ${ol()}/><path d="M166 296 L168 326 L180 326 L178 296Z" fill="${skin2}" opacity=".7"/>
        <path d="M112 342 C112 328 146 324 148 330 L148 344 L112 344Z" fill="#6B4A2E" ${ol()}/><path d="M152 330 C154 324 188 328 188 342 L188 344 L152 344Z" fill="#5A3E26" ${ol()}/><path d="M118 334 L144 336 M156 336 L182 334" stroke="#3A2618" stroke-width="3"/>`;
      const hand = (x, y, c) => `<path d="M${x - 13} ${y - 8} C${x - 14} ${y - 18} ${x + 13} ${y - 18} ${x + 13} ${y - 8} C${x + 15} ${y + 6} ${x + 6} ${y + 13} ${x} ${y + 12} C${x - 7} ${y + 13} ${x - 15} ${y + 6} ${x - 13} ${y - 8}Z" fill="${c}" ${ol(4)}/>`;
      const ka = `<path d="M96 210 C80 216 74 246 76 272 L98 272 C98 250 100 232 108 222Z" fill="${skin}" ${ol()}/><path d="M204 210 C220 216 226 246 224 272 L202 272 C202 250 200 232 192 222Z" fill="${skin2}" ${ol()}/>
        <path d="M75 250 L99 250 L99 268 L75 268Z M201 250 L225 250 L225 268 L201 268Z" fill="#6B4A2E" ${ol(3)}/>${[83, 91, 209, 217].map(x => `<circle cx="${x}" cy="259" r="2" fill="#D9B46A"/>`).join("")}
        ${hand(87, 280, skin)}${hand(213, 280, skin2)}`;
      const T = "M98 214 C100 204 200 204 202 214 L206 290 L94 290Z";
      const kt = `<path d="${T}" fill="${skin}" ${ol()}/><path d="M108 208 C120 204 180 204 192 208 L198 284 L102 284Z" fill="${m}" ${ol(4)}/><path d="M124 206 Q150 222 176 206" fill="none" ${ol(4)}/>
        <clipPath id="${u}t"><path d="${T}"/></clipPath><g clip-path="url(#${u}t)"><path d="M170 200 L212 200 L212 296 L176 296Z" fill="#000" opacity=".12"/></g>
        <path d="M110 212 L186 274 L194 264 L120 204Z" fill="#7A5232" ${ol(4)}/>${[[128, 222], [146, 237], [164, 252], [180, 265]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#D9B46A"/>`).join("")}`;
      const shorts = `<path d="M94 278 L206 278 L208 300 L198 296 L192 306 L182 298 L174 308 L164 298 L156 306 L150 298 L144 306 L136 298 L126 308 L118 298 L108 306 L102 296 L92 300Z" fill="${fur}" ${ol(4)}/>
        <path d="M112 288 L116 296 M134 286 L138 296 M160 286 L162 296 M184 288 L186 296" stroke="${shade(fur, -0.35)}" stroke-width="3"/>`;
      const kb = `<path d="M94 266 L206 266 L206 282 L94 282Z" fill="#5A3E26" ${ol(4)}/>${[104, 118, 182, 196].map(x => `<circle cx="${x}" cy="274" r="2.6" fill="#D9B46A"/>`).join("")}
        <rect x="138" y="262" width="24" height="24" rx="5" fill="#E2B84A" ${ol(4)}/><rect x="145" y="269" width="10" height="10" rx="1" fill="#6B4A2E"/>`;
      return `${kl}${ka}${kt}${shorts}${kb}`;
    }
    const legs = L.kind === "griffin"
      ? `<path d="M124 286 L122 322 L142 322 L144 286Z M156 286 L158 322 L178 322 L176 286Z" fill="${L.legs}" ${ol()}/>${[[132, 1], [168, 1]].map(([x]) => `<path d="M${x - 16} 340 L${x - 10} 322 L${x + 10} 322 L${x + 16} 340 L${x + 8} 334 L${x} 342 L${x - 8} 334Z" fill="${L.legs}" ${ol(4)}/>`).join("")}`
      : `<path d="M120 286 L118 326 L146 326 L147 286Z M153 286 L154 326 L182 326 L180 286Z" fill="${L.legs}" ${ol()}/><path d="M166 286 L168 326 L182 326 L180 286Z" fill="${shade(L.legs, -0.25)}" opacity=".55"/>
        <path d="M110 342 C110 328 146 324 148 330 L148 344 L110 344Z" fill="${L.shoe}" ${ol()}/><path d="M152 330 C154 324 190 328 190 342 L190 344 L152 344Z" fill="${shade(L.shoe, -0.18)}" ${ol()}/>`;
    const hand = (x, y, c) => `<path d="M${x - 13} ${y - 8} C${x - 14} ${y - 18} ${x + 13} ${y - 18} ${x + 13} ${y - 8} C${x + 15} ${y + 6} ${x + 6} ${y + 13} ${x} ${y + 12} C${x - 7} ${y + 13} ${x - 15} ${y + 6} ${x - 13} ${y - 8}Z" fill="${c}" ${ol(4)}/>`;
    const sleeve = L.kind === "demon" ? skin : L.kind === "griffin" ? "#F4F2EE" : m;
    const handC = L.kind === "griffin" ? "#E99A3C" : skin;
    const arms = `<path d="M96 210 C80 216 74 246 76 272 L98 272 C98 250 100 232 108 222Z" fill="${sleeve}" ${ol()}/><path d="M204 210 C220 216 226 246 224 272 L202 272 C202 250 200 232 192 222Z" fill="${shade(sleeve, -0.2)}" ${ol()}/>
      ${L.kind === "demon" ? `<path d="M76 252 L98 252 L98 264 L76 264Z M202 252 L224 252 L224 264 L202 264Z" fill="#3E6FB0" ${ol(3)}/><path d="M76 258 L98 258 M202 258 L224 258" stroke="${a}" stroke-width="3"/>` : ""}
      ${L.kind === "griffin" ? `<path d="M76 250 L98 250 L98 268 L76 268Z M202 250 L224 250 L224 268 L202 268Z" fill="#3A3A40" ${ol(3)}/>` : ""}
      ${L.kind === "succubus" ? `<path d="M76 254 L98 254 L98 266 L76 266Z M202 254 L224 254 L224 266 L202 266Z" fill="${a}" ${ol(3)}/>` : ""}
      ${L.kind === "kid" ? `<path d="M76 262 L98 262 L98 272 L76 272Z M202 262 L224 262 L224 272 L202 272Z" fill="${shade(m, -0.35)}" ${ol(3)}/>` : ""}
      ${hand(87, 280, handC)}${hand(213, 280, shade(handC, -0.12))}`;
    const T = "M98 214 C100 204 200 204 202 214 L206 290 L94 290Z";
    const torso = `<path d="${T}" fill="${m}" ${ol()}/><clipPath id="${u}t"><path d="${T}"/></clipPath><g clip-path="url(#${u}t)"><path d="M170 200 L212 200 L212 296 L176 296Z" fill="${d}" opacity=".45"/></g>`;
    let det = "";
    if (L.top === "hoodie") det = `<path d="M124 208 Q150 230 176 208" fill="none" ${ol(4)}/><path d="M140 218 L138 240 M160 218 L162 240" stroke="#F4F1EA" stroke-width="3"/><path d="M122 246 L178 246 L174 264 L126 264Z" fill="${d}" ${ol(4)}/>`;
    if (L.top === "bomber") det = `<path d="M150 210 L150 270" ${ol(4)}/><path d="M132 207 L150 232 L168 207" fill="#F4F1EA" ${ol(4)}/><rect x="166" y="234" width="16" height="12" rx="2" fill="${a}" ${ol(3)}/>`;
    if (L.top === "turtleneck") det = `<path d="M124 206 C124 194 176 194 176 206 L174 218 C162 224 138 224 126 218Z" fill="${shade(m, 0.14)}" ${ol(4)}/><circle cx="150" cy="240" r="5" fill="${a}" ${ol(3)}/>`;
    if (L.top === "demon") det = `<path d="M150 222 L150 262 M130 236 Q140 242 150 236 Q160 242 170 236 M134 252 Q142 256 150 252 Q158 256 166 252" stroke="${shade(skin, -0.35)}" stroke-width="3" fill="none"/>`;
    if (L.top === "succubus") det = `<path d="M118 210 L150 240 L182 210" fill="none" stroke="${a}" stroke-width="4"/><path d="M126 222 C136 238 164 238 174 222 L170 252 L130 252Z" fill="#7A1E2A" ${ol(4)}/><circle cx="194" cy="276" r="6" fill="#3FB27F" ${ol(3)}/>`;
    if (L.top === "griffin") det = `<path d="M112 210 C122 232 132 214 142 236 C150 214 160 236 168 214 C176 232 184 214 190 212 L194 250 C180 262 120 262 106 250Z" fill="#FFFFFF" ${ol(4)}/>`;
    // belt (and the demon's, succubus's and griffin's loincloth)
    const beltC = L.kind === "demon" ? "#3E6FB0" : L.kind === "succubus" ? "#8E1F2F" : L.kind === "griffin" ? "#5A4A3A" : "#5A3E26";
    const belt = `<path d="M94 266 L206 266 L206 282 L94 282Z" fill="${beltC}" ${ol(4)}/>${L.kind === "demon" ? `<path d="M94 270 L206 270" stroke="${a}" stroke-width="3"/>` : ""}
      <rect x="138" y="262" width="24" height="24" rx="5" fill="${L.kind === "kid" ? "#E2B84A" : a}" ${ol(4)}/><rect x="145" y="269" width="10" height="10" rx="1" fill="${shade(beltC, -0.3)}"/>
      ${L.kind === "demon" || L.kind === "griffin" ? `<path d="M134 286 L166 286 L162 314 L138 314Z" fill="${a}" ${ol(4)}/><path d="M142 292 L158 292" stroke="${shade(a, -0.3)}" stroke-width="3"/>` : ""}`;
    return `${legs}${arms}${torso}${det}${belt}`;
  }

  // ---- the head ----
  function head(L, u) {
    const s = L.skin, sd = shade(s, -0.16); const fierce = L.kind !== "kid";
    const ears = L.kind === "griffin" ? "" : fierce
      ? `<path d="M88 140 L56 122 L70 166Z" fill="${s}" ${ol()}/><path d="M212 140 L244 122 L230 166Z" fill="${sd}" ${ol()}/><path d="M80 142 L66 134 L72 154 M220 142 L234 134 L228 154" fill="none" stroke="${shade(s, -0.3)}" stroke-width="3"/>`
      : `<path d="M88 144 L62 136 L72 160 L88 168Z" fill="${s}" ${ol()}/><path d="M212 144 L238 136 L228 160 L212 168Z" fill="${sd}" ${ol()}/><path d="M80 146 L70 142 L76 156 M220 146 L230 142 L224 156" fill="none" stroke="${shade(s, -0.3)}" stroke-width="2.5"/>`;
    const face = `<path d="${HEAD}" fill="${s}" ${ol()}/><clipPath id="${u}h"><path d="${HEAD}"/></clipPath><g clip-path="url(#${u}h)"><path d="M180 58 C214 80 222 150 212 220 L230 220 L230 58Z" fill="${sd}"/></g>`;
    const eyeC = L.kind === "demon" ? "#2A1A10" : L.kind === "succubus" ? "#7A1E2A" : INK;
    const eyes = [128, 172].map(x => `<ellipse cx="${x}" cy="160" rx="5.5" ry="7" fill="${eyeC}"/><circle cx="${x + 1.8}" cy="157" r="1.8" fill="#fff"/>`).join("");
    const by = 146; const bc = L.kind === "kid" ? shade(L.hair ?? "#3A2418", -0.15) : L.kind === "griffin" ? "#8E8A84" : shade(s, -0.5);
    const brows = { bold: [`M112 ${by - 3} L140 ${by + 5}`, `M188 ${by - 3} L160 ${by + 5}`], soft: [`M114 ${by + 2} Q126 ${by - 4} 140 ${by + 2}`, `M160 ${by + 2} Q174 ${by - 4} 186 ${by + 2}`],
      sharp: [`M112 ${by - 4} L140 ${by + 6}`, `M188 ${by - 4} L160 ${by + 6}`], grumpy: [`M110 ${by - 6} L142 ${by + 8}`, `M190 ${by - 6} L158 ${by + 8}`],
      evil: [`M108 ${by - 8} L144 ${by + 8}`, `M192 ${by - 8} L156 ${by + 8}`], griffin: [`M106 ${by - 8} L144 ${by + 6}`, `M194 ${by - 8} L156 ${by + 6}`] }[L.brows] ?? [];
    const bw = L.brows === "soft" ? 7 : 11;
    const mouth = { grin: `<path d="M138 188 Q150 198 162 188 Z" fill="#7A2A22" ${ol(4)}/>`, smile: `<path d="M140 190 Q150 197 160 190" fill="none" ${ol(4)}/>`, flat: `<path d="M141 192 L159 191" ${ol(4)}/>`,
      frown: `<path d="M140 195 Q150 187 160 195" fill="none" ${ol(4)}/>`,
      fang: `<path d="M136 196 Q150 186 164 196" fill="none" ${ol(4)}/><path d="M140 194 L143 184 L147 192Z M153 192 L157 184 L160 194Z" fill="#fff" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`,
      beak: `<path d="M134 168 C134 158 166 158 166 168 C166 184 160 196 150 204 C146 196 134 186 134 168Z" fill="#F2C230" ${ol(4)}/><path d="M138 184 C146 188 154 188 162 184" fill="none" stroke="${INK}" stroke-width="3"/><path d="M142 170 L146 170" stroke="${INK}" stroke-width="3"/>` }[L.mouth] ?? "";
    const nose = L.kind === "kid" ? `<path d="M147 174 Q150 179 153 174" fill="none" stroke="${shade(s, -0.45)}" stroke-width="2.5" stroke-linecap="round"/>` : L.kind === "demon" ? `<path d="M144 174 L147 178 M156 174 L153 178" stroke="${shade(s, -0.5)}" stroke-width="3" stroke-linecap="round"/>` : L.kind === "succubus" ? `<path d="M148 172 Q150 178 153 175" fill="none" stroke="${shade(s, -0.4)}" stroke-width="2.5"/>` : "";
    const cheeks = L.kind === "kid" ? `<ellipse cx="114" cy="182" rx="9" ry="5" fill="#F08A7A" opacity=".5"/><ellipse cx="186" cy="182" rx="9" ry="5" fill="#F08A7A" opacity=".4"/>` : L.kind === "griffin" ? `<path d="M96 176 L108 170 L104 182 L118 178 M204 176 L192 170 L196 182 L182 178" fill="none" stroke="#C9C4BC" stroke-width="3"/>` : "";
    const freckles = L.freckles ? [[110, 174], [117, 177], [124, 174], [176, 174], [183, 177], [190, 174]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="${shade(s, -0.45)}"/>`).join("") : "";
    const burns = L.kind === "kid" ? `<path d="M86 150 L98 156 L94 168 L102 176 L94 186 L90 196 C86 186 84 170 86 150Z" fill="${L.hair}" ${ol(3)}/><path d="M214 150 L202 156 L206 168 L198 176 L206 186 L210 196 C214 186 216 170 214 150Z" fill="${shade(L.hair, -0.1)}" ${ol(3)}/>` : "";
    return `${ears}${face}${burns}${cheeks}${freckles}${eyes}${brows.map(p => `<path d="${p}" stroke="${bc}" stroke-width="${bw}" stroke-linecap="round"/>`).join("")}${nose}${mouth}`;
  }

  // ---- on top of the head: hair, horns, feathers, tiara ----
  function top(L) {
    const c = L.hair, hl = c ? shade(c, 0.3) : "#fff";
    // the satyr's wild spiky crown, and its variations
    const crown = `M84 132 L74 112 L88 110 L76 88 L96 92 L90 66 L110 78 L112 50 L130 68 L140 42 L152 64 L166 42 L174 68 L192 50 L194 78 L212 66 L206 92 L226 88 L212 110 L226 112 L216 132 L204 118 L198 128 L186 112 L176 124 L166 110 L156 122 L146 108 L136 122 L126 110 L116 124 L106 112 L98 128 L92 118Z`;
    switch (L.style) {
      case "wild": return `<path d="${crown}" fill="${c}" ${ol()}/><path d="M112 62 L120 82 M140 50 L144 74 M166 50 L164 74 M192 62 L184 82" stroke="${hl}" stroke-width="3"/>`;
      case "wildlong": return `<path d="M82 132 C72 180 76 236 92 254 L104 250 L100 190 Z M218 132 C228 180 224 236 208 254 L196 250 L200 190Z" fill="${c}" ${ol()}/><path d="${crown}" fill="${c}" ${ol()}/><path d="M120 66 L126 84 M152 52 L152 76 M180 66 L176 84" stroke="${hl}" stroke-width="3"/>`;
      case "topknot": return `<path d="M86 122 C84 80 112 60 150 60 C188 60 216 80 214 122Z" fill="${c}" ${ol()}/><path d="M136 52 L128 26 L144 38 L150 18 L156 38 L172 26 L164 52Z" fill="${c}" ${ol(4)}/><path d="M84 132 L78 108 L94 104 L88 84 L108 88 L110 66 L128 76 L150 60 L172 76 L190 66 L192 88 L212 84 L206 104 L222 108 L216 132 L202 116 L190 126 L178 112 L164 124 L150 110 L136 124 L122 112 L110 126 L98 116Z" fill="${c}" ${ol()}/><path d="M118 80 L124 96 M182 80 L176 96" stroke="${hl}" stroke-width="3"/>`;
      case "shaggy": return `<path d="M82 136 C74 100 92 66 120 58 C134 50 166 50 180 58 C208 66 226 100 218 136 L208 124 L204 138 L192 118 L186 134 L174 114 L166 130 L156 112 L148 128 L138 112 L130 130 L122 114 L114 134 L106 118 L98 138 L92 122Z" fill="${c}" ${ol()}/><path d="M118 70 Q136 60 152 64 M168 64 Q184 66 196 78" stroke="${hl}" stroke-width="3" fill="none"/>`;
      case "spiky": return `<path d="M84 128 L80 96 L96 100 L92 72 L114 84 L118 56 L136 76 L150 50 L162 76 L182 58 L184 84 L206 74 L204 100 L220 98 L216 128 C206 106 190 96 172 98 C152 106 124 102 104 106 C96 112 88 118 84 128Z" fill="${c}" ${ol()}/><path d="M124 78 L132 92 M156 66 L160 86 M182 74 L184 90" stroke="${hl}" stroke-width="3"/>`;
      case "beanie": return `<circle cx="104" cy="70" r="15" fill="${L.main}" ${ol()}/><circle cx="196" cy="70" r="15" fill="${L.main}" ${ol()}/><circle cx="104" cy="70" r="7" fill="${shade(L.main, -0.3)}"/><circle cx="196" cy="70" r="7" fill="${shade(L.main, -0.3)}"/>
        <path d="M84 120 C82 78 110 58 150 58 C190 58 218 78 216 120Z" fill="${L.main}" ${ol()}/><path d="M80 112 L220 112 L220 130 L80 130Z" fill="${shade(L.main, -0.2)}" ${ol()}/>${[96, 112, 128, 144, 160, 176, 192, 208].map(x => `<path d="M${x} 115 L${x} 127" stroke="${shade(L.main, -0.4)}" stroke-width="2"/>`).join("")}
        <path d="M92 130 L98 140 L104 130 M196 130 L202 140 L208 130" fill="${c}" ${ol(3)}/>`;
      case "long": return `<path d="M84 132 C80 84 110 60 150 60 C194 60 222 86 216 132 C208 108 190 96 166 94 C146 106 118 110 100 108 C92 116 88 124 84 132Z" fill="${c}" ${ol()}/><path d="M118 76 Q140 66 162 70" stroke="${hl}" stroke-width="3" fill="none"/>`;
      case "bun": return `<circle cx="150" cy="50" r="21" fill="${c}" ${ol()}/><path d="M84 134 C80 84 112 62 150 62 C190 62 220 84 216 134 C206 106 186 92 150 92 C130 92 120 106 104 112 C94 118 88 126 84 134Z" fill="${c}" ${ol()}/><path d="M150 92 C140 104 118 114 104 114" stroke="${hl}" stroke-width="3" fill="none"/>`;
      case "curly": return `<g fill="${c}" ${ol(4)}>${[[100, 96], [120, 76], [144, 66], [168, 68], [190, 80], [206, 102], [88, 120], [214, 124]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="19"/>`).join("")}</g>`;
      case "short": return `<path d="M86 128 C84 84 112 62 150 62 C188 62 216 84 214 128 C204 106 184 98 150 98 C118 98 96 106 86 128Z" fill="${c}" ${ol()}/>`;
      case "ponytail": return `<path d="M86 130 C82 82 112 60 150 60 C190 60 220 82 214 130 C206 104 188 94 166 92 C150 104 120 108 102 106 C94 114 88 122 86 130Z" fill="${c}" ${ol()}/>
        <path d="M110 70 L118 50 L126 68Z M174 68 L182 50 L190 70Z" fill="#C8283C" ${ol(4)}/><path d="M112 86 Q150 72 188 86 L184 94 Q150 82 116 94Z" fill="#D4A43A" ${ol(3)}/><circle cx="150" cy="82" r="5" fill="#C8283C" ${ol(2)}/>`;
      default: break;
    }
    if (L.kind === "demon") return `<path d="M100 84 C78 76 72 50 90 34 C92 54 104 64 122 70Z" fill="#2A2228" ${ol(4)}/><path d="M200 84 C222 76 228 50 210 34 C208 54 196 64 178 70Z" fill="#1E181C" ${ol(4)}/><path d="M90 60 L102 60 M210 60 L198 60" stroke="#5A5058" stroke-width="3"/>`;
    if (L.kind === "griffin") return `<path d="M88 112 L80 80 L98 90 L96 62 L116 78 L122 50 L138 72 L150 46 L162 72 L178 50 L184 78 L204 62 L202 90 L220 80 L212 112 C196 100 104 100 88 112Z" fill="#FFFFFF" ${ol()}/><path d="M116 70 L124 86 M150 56 L150 80 M184 70 L176 86" stroke="#D8D3CC" stroke-width="3"/>`;
    return "";
  }
  function extras(L) {
    switch (L.extra) {
      case "headphones": return `<path d="M80 136 C78 70 222 70 220 136" fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="round"/><path d="M80 136 C78 70 222 70 220 136" fill="none" stroke="${L.kind === "kid" ? L.accent : "#F2C14E"}" stroke-width="5" stroke-linecap="round"/>
        <rect x="68" y="136" width="22" height="38" rx="10" fill="${L.kind === "kid" ? L.accent : "#F2C14E"}" ${ol()}/><rect x="210" y="136" width="22" height="38" rx="10" fill="${shade(L.kind === "kid" ? L.accent : "#F2C14E", -0.2)}" ${ol()}/>`;
      case "glasses": return `<g fill="none" ${ol(5)}><circle cx="128" cy="160" r="15"/><circle cx="172" cy="160" r="15"/><path d="M143 158 Q150 153 157 158"/></g><g fill="#fff" opacity=".2"><circle cx="128" cy="160" r="12"/><circle cx="172" cy="160" r="12"/></g>`;
      case "goggles": return `<path d="M86 116 L214 116" stroke="${INK}" stroke-width="10"/><path d="M86 116 L214 116" stroke="#6B4FA0" stroke-width="4"/><rect x="110" y="100" width="80" height="30" rx="14" fill="#6B4FA0" ${ol()}/><rect x="118" y="106" width="64" height="18" rx="9" fill="#7FD6E8" opacity=".85"/><path d="M126 110 L138 110" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;
      case "cap": return `<path d="M88 112 C88 74 116 60 150 60 C186 60 212 76 212 112Z" fill="${L.accent}" ${ol()}/><path d="M150 112 L234 112 C232 122 216 126 198 124 L150 122Z" fill="${shade(L.accent, -0.2)}" ${ol()}/>`;
      default: return "";
    }
  }

  /** Is there a picture for this portrait in web/portraits/ (listed by the server)? */
  const custom = (id, recruit, evil) => { const files = window.PORTRAIT_FILES || []; const base = `${id}${recruit > 1 ? "-" + recruit : ""}${evil ? "-evil" : ""}`;
    return files.find(f => f.replace(/\.(png|jpe?g|webp)$/i, "") === base); };

  /** The portrait as an SVG string (or an <img> when the owner supplied a picture). opts: evil, angel, hired, label. */
  window.portrait = function (id, recruit = 1, opts = {}) {
    id = String(id).replace(/^guest-cf-(\d+).*$/, "guild-cf-$1"); // a player brought from the Chart Fanatics guild keeps its face
    // A Good: the owner's picture web/portraits/<good id>.png (for example evil-crypto-bull-1.png) when there is one,
    // otherwise the angel drawing with a golden crown and a gold card.
    const files = window.PORTRAIT_FILES || []; const gpic = opts.good && opts.goodId ? files.find(f => f.replace(/\.(png|jpe?g|webp)$/i, "") === opts.goodId) : null;
    if (gpic) return `<img class="portrait-img" src="portraits/${encodeURIComponent(gpic)}" alt="${opts.label ?? "portrait"}">`;
    if (opts.good) { const svg = window.portrait(id, recruit, { ...opts, good: false, angel: true });
      return svg.replace("</svg>", `<rect y="20" width="300" height="380" fill="#F2C94C" opacity=".12"/><g transform="translate(150 54)"><path d="M-40 18 L-46 -14 L-22 2 L0 -22 L22 2 L46 -14 L40 18Z" fill="#F2C94C" stroke="#2A1A10" stroke-width="5" stroke-linejoin="round"/><circle cx="0" cy="-22" r="5" fill="#C8283C" stroke="#2A1A10" stroke-width="3"/><circle cx="-46" cy="-14" r="4" fill="#3E6FB0" stroke="#2A1A10" stroke-width="2.5"/><circle cx="46" cy="-14" r="4" fill="#3E6FB0" stroke="#2A1A10" stroke-width="2.5"/></g></svg>`); }
    const pic = opts.angel ? null : custom(id, recruit, !!opts.evil); if (pic) return `<img class="portrait-img" src="portraits/${encodeURIComponent(pic)}" alt="${opts.label ?? "portrait"}">`;
    const L = look(id, recruit, opts); const u = `p${hash(`${id}|${recruit}|${L.kind}|${opts.label ?? ""}`).toString(36)}`;
    return `<svg viewBox="0 20 300 380" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${opts.label ?? "portrait"}" preserveAspectRatio="xMidYMid slice">${card(u)}
      <g transform="translate(150 354) scale(.98) translate(-150 -354)">${behind(L)}${body(L, u)}${head(L, u)}${top(L)}${extras(L)}</g></svg>`;
  };
})();
