import { describe, it, expect } from "vitest";
import {
  parse,
  compile,
  match,
  stringify,
  pathToRegexp,
  type TokenData,
  PathError,
} from "./index.js";
import {
  PARSER_TESTS,
  COMPILE_TESTS,
  MATCH_TESTS,
  STRINGIFY_TESTS,
} from "./cases.spec.js";

/**
 * Dynamically generate the entire test suite.
 */
describe("path-to-regexp", () => {
  describe("PathError", () => {
    it("should contain original path and debug url", () => {
      const error = new PathError(
        "Unexpected end at index 7, expected }",
        "/{:foo,",
      );

      expect(error).toBeInstanceOf(TypeError);
      expect(error.message).toBe(
        "Unexpected end at index 7, expected }: /{:foo,; visit https://git.new/pathToRegexpError for info",
      );
      expect(error.originalPath).toBe("/{:foo,");
    });

    it("should omit original url when undefined", () => {
      const error = new PathError(
        "Unexpected end at index 7, expected }",
        undefined,
      );

      expect(error).toBeInstanceOf(TypeError);
      expect(error.message).toBe(
        "Unexpected end at index 7, expected }; visit https://git.new/pathToRegexpError for info",
      );
      expect(error.originalPath).toBeUndefined();
    });
  });

  describe("parse errors", () => {
    it.each(["/{", "/{:foo,", "/{:foo/{x,y}"])(
      "should throw on unbalanced group: %s",
      (path) => {
        expect(() => parse(path)).toThrow(
          new PathError(
            `Unexpected end at index ${path.length}, expected }`,
            path,
          ),
        );
      },
    );

    it("should throw on missing param name", () => {
      expect(() => parse("/:/")).toThrow(
        new PathError("Missing parameter name at index 2", "/:/"),
      );
    });

    it("should throw on missing wildcard name", () => {
      expect(() => parse("/*/")).toThrow(
        new PathError("Missing parameter name at index 2", "/*/"),
      );
    });

    it("should throw on unterminated quote", () => {
      expect(() => parse('/:"foo')).toThrow(
        new PathError("Unterminated quote at index 2", '/:"foo'),
      );
    });

    it("should throw on eol backslash", () => {
      expect(() => parse("/foo\\")).toThrow(
        new PathError("Unexpected end after \\ at index 5", "/foo\\"),
      );
    });

    it("should throw on eol backslash in group", () => {
      expect(() => parse("/foo/{bar\\")).toThrow(
        new PathError("Unexpected end after \\ at index 10", "/foo/{bar\\"),
      );
    });

    it("should throw on eol backslash after param", () => {
      expect(() => parse("/foo/:bar\\")).toThrow(
        new PathError("Unexpected end after \\ at index 10", "/foo/:bar\\"),
      );
    });

    it("should throw on eol backslash after wildcard", () => {
      expect(() => parse("/foo/*bar\\")).toThrow(
        new PathError("Unexpected end after \\ at index 10", "/foo/*bar\\"),
      );
    });

    it("should throw on eol backslash in quoted param", () => {
      expect(() => parse('/foo/:"bar\\')).toThrow(
        new PathError("Unterminated quote at index 6", '/foo/:"bar\\'),
      );
    });

    it.each(["}", "(", ")", "[", "]", "+", "?", "!"])(
      "should throw on unexpected character %s",
      (char) => {
        expect(() => parse(`/foo/${char}`)).toThrow(
          new PathError(`Unexpected ${char} at index 5`, `/foo/${char}`),
        );
      },
    );
  });

  describe("compile errors", () => {
    it("should throw when a param is missing", () => {
      const toPath = compile("/a/:b/c");

      expect(() => {
        toPath();
      }).toThrow(new TypeError("Missing parameters: b"));
    });

    it("should throw when expecting a repeated value", () => {
      const toPath = compile("/*foo");

      expect(() => {
        toPath({ foo: [] });
      }).toThrow(new TypeError('Expected "foo" to be a non-empty array'));
    });

    it("should throw when param gets an array", () => {
      const toPath = compile("/:foo");

      expect(() => {
        toPath({ foo: [] });
      }).toThrow(new TypeError('Expected "foo" to be a non-empty string'));
    });

    it("should throw when a wildcard is not an array", () => {
      const toPath = compile("/*foo");

      expect(() => {
        toPath({ foo: "a" });
      }).toThrow(new TypeError('Expected "foo" to be a non-empty array'));
    });

    it("should throw when a wildcard array value is not a string", () => {
      const toPath = compile("/*foo");

      expect(() => {
        toPath({ foo: [1, "a"] as any });
      }).toThrow(new TypeError('Expected "foo/0" to be a string'));
    });

    it("should throw when a wildcard array yields an empty path", () => {
      const toPath = compile("/*foo");

      expect(() => {
        toPath({ foo: [""] });
      }).toThrow(new TypeError('Expected "foo" to be a non-empty array'));
    });
  });

  describe("pathToRegexp errors", () => {
    it("should throw when missing text between params", () => {
      expect(() => pathToRegexp("/:foo:bar")).toThrow(
        new PathError('Missing text before "bar" param', "/:foo:bar"),
      );
    });

    it("should throw when missing text between params using TokenData", () => {
      expect(() =>
        pathToRegexp({
          tokens: [
            { type: "param", name: "a" },
            { type: "param", name: "b" },
          ],
        }),
      ).toThrow(new PathError('Missing text before "b" param', undefined));
    });

    it("should throw with `originalPath` when missing text between params using TokenData", () => {
      expect(() =>
        pathToRegexp({
          tokens: [
            { type: "param", name: "a" },
            { type: "param", name: "b" },
          ],
          originalPath: "/[a][b]",
        }),
      ).toThrow(new PathError('Missing text before "b" param', "/[a][b]"));
    });

    it("should contain the error line", () => {
      expect.hasAssertions();

      try {
        pathToRegexp("/:");
      } catch (error) {
        const stack = (error as Error).stack
          ?.split("\n")
          .slice(0, 6)
          .join("\n");
        expect(stack).toContain("index.spec.ts");
      }
    });

    it("should throw when too many alternative routes are generated", () => {
      const segments = new Array(10).fill("{/x}").join("");

      expect(() => pathToRegexp(segments)).toThrow(
        new PathError("Too many path combinations", segments),
      );
    });
  });

  describe("stringify errors", () => {
    it("should error on unknown token", () => {
      expect(() =>
        stringify({ tokens: [{ type: "unknown", value: "test" } as any] }),
      ).toThrow(new TypeError("Unknown token type: unknown"));
    });
  });

  describe.each(PARSER_TESTS)(
    "parse $path with $options",
    ({ path, options, expected }) => {
      it("should parse the path", () => {
        const data = parse(path, options);
        expect(data).toEqual(expected);
      });
    },
  );

  describe.each(STRINGIFY_TESTS)(
    "stringify $tokens with $options",
    ({ data, expected }) => {
      it("should stringify the path", () => {
        const path = stringify(data);
        expect(path).toEqual(expected);
      });
    },
  );

  describe.each(["param", "wildcard"] as const)(
    "stringify %s followed by empty text",
    (type) => {
      it.each([
        ["bar", '"foo"bar'],
        ["\u{1D6FC}", '"foo"\u{1D6FC}'],
        ["/bar", "foo/bar"],
        ["", "foo"],
      ])("should preserve the name before %j", (suffix, expected) => {
        const data: TokenData = {
          tokens: [
            { type: "text", value: "/" },
            { type, name: "foo" },
            { type: "text", value: "" },
            { type: "text", value: "" },
            { type: "text", value: suffix },
          ],
        };
        const path = stringify(data);
        const params = { foo: type === "param" ? "value" : ["value", "more"] };

        expect(path).toBe(`/${type === "param" ? ":" : "*"}${expected}`);
        expect(compile(path)(params)).toBe(compile(data)(params));
      });
    },
  );

  describe("multi-character delimiter across consecutive text tokens", () => {
    it("should reset segment wildcard when delimiter spans adjacent text tokens", () => {
      const splitData: TokenData = {
        tokens: [
          { type: "text", value: "/" },
          { type: "wildcard", name: "a" },
          { type: "text", value: "-" },
          { type: "text", value: "-" },
          { type: "param", name: "b" },
          { type: "text", value: ".txt" },
        ],
      };

      expect(pathToRegexp(splitData, { delimiter: "--" }).regexp.source).toBe(
        pathToRegexp("/*a--:b.txt", { delimiter: "--" }).regexp.source,
      );
      expect(match(splitData, { delimiter: "--" })("/x--foo--.txt")).toBe(
        false,
      );
      expect(match(splitData, { delimiter: "--" })("/x--foo.txt")).toEqual({
        path: "/x--foo.txt",
        params: { a: ["x"], b: "foo" },
      });
    });

    it("should reset segment wildcard when delimiter spans an optional group boundary", () => {
      const matchDash = match("/*a-{-}:b.txt", { delimiter: "--" });
      expect(matchDash("/x--foo.txt")).toEqual({
        path: "/x--foo.txt",
        params: { a: ["x"], b: "foo" },
      });
      expect(matchDash("/x-foo.txt")).toEqual({
        path: "/x-foo.txt",
        params: { a: ["x"], b: "foo" },
      });
      expect(matchDash("/x--foo--.txt")).toEqual({
        path: "/x--foo--.txt",
        params: { a: ["x", "foo"], b: "-" },
      });

      const matchPct = match("/*a%2{5}:b.txt", { delimiter: "%25" });
      expect(matchPct("/x%25foo.txt")).toEqual({
        path: "/x%25foo.txt",
        params: { a: ["x"], b: "foo" },
      });
      expect(matchPct("/x%25foo%25.txt")).toEqual({
        path: "/x%25foo%25.txt",
        params: { a: ["x", "foo"], b: "5" },
      });
    });

    it("should detect delimiter spanning adjacent text tokens in param lookahead", () => {
      const splitData: TokenData = {
        tokens: [
          { type: "text", value: "/" },
          { type: "param", name: "a" },
          { type: "text", value: "-" },
          { type: "text", value: "-" },
          { type: "text", value: "x" },
          { type: "param", name: "b" },
        ],
      };

      expect(pathToRegexp(splitData, { delimiter: "--" }).regexp.source).toBe(
        pathToRegexp("/:a--x:b", { delimiter: "--" }).regexp.source,
      );
      expect(
        pathToRegexp("/:a-{-}x:b", { delimiter: "--" }).regexp.source,
      ).toBe(
        pathToRegexp(["/:a--x:b", "/:a-x:b"], { delimiter: "--" }).regexp
          .source,
      );
    });
  });

  describe.each(COMPILE_TESTS)(
    "compile $path with $options",
    ({ path, options, tests }) => {
      it.each(tests)("should compile $input", ({ input, expected }) => {
        const toPath = compile(path, options);

        if (expected === null) {
          expect(() => toPath(input)).toThrow();
        } else {
          expect(toPath(input)).toEqual(expected);
        }
      });
    },
  );

  describe.each(MATCH_TESTS)(
    "match $path with $options",
    ({ path, options, tests, testOptions }) => {
      it.each(tests)(
        "should match $input",
        testOptions ?? {},
        ({ input, expected }) => {
          const fn = match(path, options);
          expect(fn(input)).toEqual(expected);
        },
      );
    },
  );
});
