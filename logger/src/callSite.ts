// Stack of the code that called the logger, without winston and library frames
function callSite(): string {
  return (new Error().stack ?? '').split('\n').slice(1)
    .filter((line) => !line.includes('node_modules') && !line.includes(__dirname))
    .join('\n');
}

export default callSite;