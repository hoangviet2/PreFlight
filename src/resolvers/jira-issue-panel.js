import ResolverModule from '@forge/resolver';
// "type": "module" makes Forge's bundler hand back the CJS exports object, not the class; vitest hands back the class.
const Resolver = ResolverModule.default ?? ResolverModule;

const resolver = new Resolver();

resolver.define('getGreeting', (req) => {
  console.log(req);
  return 'Hello, world!';
});

export const handler = resolver.getDefinitions();
