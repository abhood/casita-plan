import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const opts = {
  entryPoints: ["src/index.ts"],
  bundle: true,
  format: "esm",
  target: "es2021",
  minify: !watch,
  sourcemap: false,
  outfile: "../custom_components/casita_plan/www/casita-plan.js",
  legalComments: "eof",            // keep the lit BSD-3-Clause notices in the bundle
  logLevel: "info",
};
if (watch) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
} else {
  await esbuild.build(opts);
}
