import path from 'node:path';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const rootDir = process.cwd();
const mainFilePath = path.join(rootDir, 'src', 'main', 'ipc.ts');
const rendererFilePath = path.join(rootDir, 'src', 'renderer', 'state', 'formatters.ts');
const functionName = 'buildOutputPath';

function extractFunctionSource(fileContent, targetFunctionName) {
  const signatureIndex = fileContent.indexOf(`function ${targetFunctionName}`);
  if (signatureIndex < 0) {
    throw new Error(`Cannot find function ${targetFunctionName}.`);
  }

  const bodyStartIndex = fileContent.indexOf('{', signatureIndex);
  if (bodyStartIndex < 0) {
    throw new Error(`Cannot find function body for ${targetFunctionName}.`);
  }

  let depth = 0;
  for (let index = bodyStartIndex; index < fileContent.length; index += 1) {
    const char = fileContent[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return fileContent.slice(signatureIndex, index + 1);
      }
    }
  }

  throw new Error(`Cannot find closing brace for ${targetFunctionName}.`);
}

function transpileFunctionToJs(tsFunctionSource, targetFunctionName) {
  const lines = tsFunctionSource.replace(/\bexport\s+/g, '').split(/\r?\n/);
  const signaturePattern = new RegExp(`^function\\s+${targetFunctionName}\\s*\\((.*)\\)\\s*:\\s*[^\\{]+\\{\\s*$`);
  const signatureMatch = lines[0].match(signaturePattern);
  if (signatureMatch === null) {
    throw new Error(`Cannot parse TypeScript function signature: ${targetFunctionName}`);
  }

  const rawParams = signatureMatch[1];
  const jsParams = rawParams
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => part.replace(/:\s*.+$/, ''))
    .join(', ');

  lines[0] = `function ${targetFunctionName}(${jsParams}) {`;
  return lines.join('\n');
}

function loadFunctionFromFile(fileContent, targetFunctionName, context = {}) {
  const tsFunctionSource = extractFunctionSource(fileContent, targetFunctionName);
  const jsFunctionSource = transpileFunctionToJs(tsFunctionSource, targetFunctionName);
  return vm.runInNewContext(`${jsFunctionSource}\n${targetFunctionName};`, { ...context });
}

const [mainFileContent, rendererFileContent] = await Promise.all([
  readFile(mainFilePath, 'utf8'),
  readFile(rendererFilePath, 'utf8'),
]);

const buildOutputPathFromMain = loadFunctionFromFile(mainFileContent, functionName, { path });
const buildOutputPathFromRenderer = loadFunctionFromFile(rendererFileContent, functionName);

const samples = [
  'movie.mp4',
  'movie',
  'folder/movie.mp4',
  'folder/movie.ts',
  'folder/movie.name.with.dots.mp4',
  'C:\\videos\\clip.ts',
  'C:\\videos\\clip.mp4',
  '\\\\server\\share\\clip.mts',
  '/home/user/video.mts',
];

for (const inputPath of samples) {
  for (const outputMode of ['fixed', 'overwrite']) {
    const left = buildOutputPathFromMain(inputPath, outputMode);
    const right = buildOutputPathFromRenderer(inputPath, outputMode);
    if (left !== right) {
      console.error(`Output path mismatch detected for input="${inputPath}", mode="${outputMode}"`);
      console.error(`main:     ${left}`);
      console.error(`renderer: ${right}`);
      process.exit(1);
    }
  }
}
