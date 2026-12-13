/* Shared by build.cjs and simulate.cjs: fills the page template with the core and the graphs. */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
module.exports = function page(graphs) {
  return fs
    .readFileSync(path.join(root, "template", "atlas.html"), "utf8")
    .replace("/*__ATLAS_CORE__*/", () => fs.readFileSync(path.join(root, "lib", "core.cjs"), "utf8"))
    .replace("__ATLAS_GRAPHS__", () => JSON.stringify(graphs).replace(/<\//g, "<\\/"));
};
