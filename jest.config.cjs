module.exports = {
	rootDir: __dirname,
	roots: ['./tests/vendor'],
	testMatch: ['**/*.test.ts'],
	testEnvironment: 'node',
	timers: 'legacy',
	transform: {
		'^.+\\.ts$': ['ts-jest', { tsconfig: 'tests/vendor/tsconfig.json' }]
	},
	moduleFileExtensions: ['ts', 'js', 'json']
};
