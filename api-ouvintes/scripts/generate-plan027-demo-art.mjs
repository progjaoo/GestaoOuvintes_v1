import { mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import sharp from "sharp";

// Local test artwork only. Run with an optional output directory.
const output = resolve(process.argv[2] ?? "local-dev/plan027-demo");
await mkdir(output, { recursive: true });

const designs = [
  { name: "programacao", color: "#1360E8", accent: "#FFC300", desktop: "Demonstração local · Programação ao vivo", mobile: "Demonstração local · Ao vivo" },
  { name: "radio", color: "#141414", accent: "#FFC300", desktop: "Demonstração local · Rádio 88 FM", mobile: "Demonstração local · Rádio 88 FM" },
];

function artwork(width, height, design, label, mobile) {
  const size = mobile ? 13 : 18;
  const lines = Array.from({ length: mobile ? 5 : 9 }, (_, i) => {
    const x = width - 16 - i * (mobile ? 7 : 12);
    const h = 7 + ((i * 7 + 5) % 19);
    return '<path d="M' + x + ' ' + (24-h/2) + 'v' + h + '" stroke="' + design.accent + '" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>';
  }).join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width * 2 + '" height="96" viewBox="0 0 ' + width + ' ' + height + '">' +
    '<rect width="100%" height="100%" fill="' + design.color + '"/>' +
    '<path d="M0 0h' + (mobile ? 12 : 22) + 'l-8 48H0z" fill="' + design.accent + '"/>' +
    '<text x="' + (width / 2) + '" y="30" fill="#FFFFFF" text-anchor="middle" font-family="Arial,sans-serif" font-size="' + size + '" font-weight="700">' + label + '</text>' +
    lines + '</svg>';
}

for (const design of designs) {
  for (const variant of ["desktop", "mobile"]) {
    const mobile = variant === "mobile";
    const width = mobile ? 390 : 1200;
    const svg = artwork(width, 48, design, design[variant], mobile);
    await sharp(Buffer.from(svg)).png().toFile(join(output, design.name + "-" + variant + ".png"));
  }
}
console.log("Artes locais geradas em " + output);
