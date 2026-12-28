import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globMatch } from '../src/glob-match.js';

function assertMatches(pattern, filePath) {
  assert.equal(globMatch(pattern, filePath), true, `${pattern} should match ${filePath}`);
}

function assertDoesNotMatch(pattern, filePath) {
  assert.equal(globMatch(pattern, filePath), false, `${pattern} should not match ${filePath}`);
}

test('a pattern without slash matches the basename at any depth', () => {
  assertMatches('pom.xml', 'pom.xml');
  assertMatches('pom.xml', 'services/api/pom.xml');
  assertMatches('Dockerfile.*', 'deploy/Dockerfile.prod');
  assertMatches('compose*.y*ml', 'compose.override.yaml');
  assertDoesNotMatch('pom.xml', 'pom.xml.bak');
  assertDoesNotMatch('pom.xml', 'old-pom.xml');
  assertDoesNotMatch('pom.xml', 'pom.xml/readme.txt');
});

test('a pattern with slash matches the whole relative path', () => {
  assertMatches('src/main/java/**', 'src/main/java/com/acme/App.java');
  assertMatches('.github/workflows/**', '.github/workflows/ci.yml');
  assertDoesNotMatch('src/main/java/**', 'src/test/java/AppTest.java');
  assertDoesNotMatch('src/main/java/**', 'services/api/src/main/java/App.java');
});

test('** crosses directories, including none, and only at a directory boundary', () => {
  assertMatches('**/*.go', 'internal/load/reader.go');
  assertMatches('**/*.go', 'main.go');
  assertMatches('app/**/*.tsx', 'app/(auth)/login/page.tsx');
  assertMatches('app/**/page.tsx', 'app/page.tsx');
  assertDoesNotMatch('app/**/page.tsx', 'app/homepage.tsx');
});

test('* and ? do not cross directories', () => {
  assertMatches('src/*.js', 'src/a.js');
  assertDoesNotMatch('src/*.js', 'src/lib/a.js');
  assertDoesNotMatch('src/a?b.js', 'src/a/b.js');
});

test('? matches exactly one character', () => {
  assertMatches('task-?.md', 'task-1.md');
  assertDoesNotMatch('task-?.md', 'task-12.md');
  assertDoesNotMatch('task-?.md', 'task-.md');
});

test('regex metacharacters in the pattern are literal', () => {
  assertMatches('a+b.txt', 'a+b.txt');
  assertDoesNotMatch('a+b.txt', 'aab.txt');
  assertDoesNotMatch('pom.xml', 'pomAxml');
  assertMatches('app/(auth)/[id]/*.tsx', 'app/(auth)/[id]/page.tsx');
});

test('a leading ./ or / on the path is ignored and backslashes are normalized', () => {
  assertMatches('src/main/java/**', './src/main/java/A.java');
  assertMatches('src/main/java/**', '/src/main/java/A.java');
  assertMatches('src/main/java/**', 'src\\main\\java\\A.java');
  assertMatches('src/main/java/**', '.\\src\\main\\java\\A.java');
});

test('wildcards combine inside one segment and across several', () => {
  assertMatches('a*b*c', 'aXbYbZc');
  assertDoesNotMatch('a*b*c', 'aXbYbZ');
  assertMatches('src/**/a*/**/z?.js', 'src/x/ab/c/d/z1.js');
  assertMatches('a/**b', 'a/x/y/b');
  assertDoesNotMatch('a/*b', 'a/x/b');
  assertMatches('**', 'a/b/c');
});

test('many wildcards do not make the match explode', () => {
  // With backtracking the time multiplies with each wildcard; the pattern can come from any repo's context file.
  assertDoesNotMatch(`${'a*'.repeat(12)}b`, 'a'.repeat(64));
  assertDoesNotMatch(`${'**/a*'.repeat(12)}b`, 'a/'.repeat(60));
});
