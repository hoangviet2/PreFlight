import Resolver from '@forge/resolver';

const resolver = new Resolver();

resolver.define('getGreeting', (req) => {
  console.log(req);
  return 'Hello, world!';
});

export const handler = resolver.getDefinitions();
