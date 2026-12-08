declare module 'spdx-satisfies' {
  const satisfies: (first: string, second: string[]) => boolean;
  export default satisfies;
}
