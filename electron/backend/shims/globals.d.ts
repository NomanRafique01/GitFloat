/**
 * Ambient types for the Git Alpha backend build:
 * - `Thenable` used by the verbatim-ported Git Graph sources
 * - `fs.realpath.native` (from vendor_lib/src/utils/@types/node)
 */

type Thenable<TResult> = PromiseLike<TResult>;

declare module 'fs' {
	namespace realpath {
		function native(path: PathLike, callback: (err: NodeJS.ErrnoException | null, resolvedPath: string) => void): void;
	}
}
