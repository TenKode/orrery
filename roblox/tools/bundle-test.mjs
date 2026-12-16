// Bundles the server modules and the client script into one Luau file that runs under the stock `luau` CLI, with a
// tiny stand-in for Roblox's `script` / `require(instance)` so the same sources run unchanged.
// Usage: node roblox/tools/bundle-test.mjs <tests.luau> <out.luau>
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../src', import.meta.url).pathname;
const [, , testFile, outFile] = process.argv;

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.luau')) out.push(p);
  }
  return out;
}

let bundle = `--!nocheck
local __defs = {}
local __cache = {}
local __nodes = {}
local function __node(path)
  if __nodes[path] then return __nodes[path] end
  local parentPath, name = string.match(path, "^(.*)/([^/]+)$")
  if not parentPath then parentPath, name = nil, path end
  local node = setmetatable({ __path = path, Name = name }, {
    __index = function(self, k)
      if k == "Parent" then return parentPath and __node(parentPath) or nil end
      if k == "WaitForChild" or k == "FindFirstChild" then return function(_, child) return __node(path .. "/" .. child) end end
      return __node(path .. "/" .. k)
    end,
  })
  __nodes[path] = node
  return node
end
local function require(inst)
  local path = inst.__path
  if __cache[path] ~= nil then return __cache[path] end
  local def = __defs[path]
  assert(def, "no module at " .. tostring(path))
  local value = def(inst)
  __cache[path] = value
  return value
end
`;
for (const file of walk(root)) {
  const path = relative(root, file).replace(/\.luau$/, '').replace(/\.(server|client)$/, '').replace(/\\/g, '/');
  const src = readFileSync(file, 'utf8');
  bundle += `__defs[${JSON.stringify(path)}] = function(script)\n${src}\nend\n`;
}
const fixtures = new URL('../tests/fixtures', import.meta.url).pathname;
for (const file of walk(fixtures)) {
  const path = 'fixtures/' + relative(fixtures, file).replace(/\.luau$/, '').replace(/\\/g, '/');
  bundle += `__defs[${JSON.stringify(path)}] = function(script)\n${readFileSync(file, 'utf8')}\nend\n`;
}
bundle += `local function module(path) return require(__node(path)) end\n`;
bundle += readFileSync(testFile, 'utf8');
writeFileSync(outFile, bundle);
