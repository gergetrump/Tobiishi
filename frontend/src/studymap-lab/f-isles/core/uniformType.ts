/** A TSL uniform node holding a value of type T (loosely typed: the node API is dynamic). */
export type UniformNode<T> = any & { value: T };
