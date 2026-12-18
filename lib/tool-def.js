/** 把内部参数描述转换成 JSON Schema。 */
export function toJsonSchema(spec) {
  if (spec.type === 'json') return annotations(spec)
  if (spec.oneOf !== undefined) return { ...annotations(spec), oneOf: spec.oneOf.map(toJsonSchema) }
  if (spec.type === 'object') {
    const node = { type: 'object', additionalProperties: spec.additionalProperties ?? false, ...annotations(spec) }
    if (spec.properties !== undefined) {
      const required = Object.entries(spec.properties)
        .filter(([, property]) => property.required === true)
        .map(([name]) => name)
      node.properties = Object.fromEntries(
        Object.entries(spec.properties).map(([name, property]) => [name, toJsonSchema(property)]),
      )
      if (required.length > 0) node.required = required
    }
    return node
  }
  if (spec.type === 'array') {
    return { ...(spec.items === undefined ? {} : { items: toJsonSchema(spec.items) }), type: 'array', ...annotations(spec) }
  }
  return { ...(spec.type === undefined ? {} : { type: spec.type }), ...annotations(spec) }
}

function annotations(spec) {
  const carried = {}
  for (const key of ['description', 'title', 'default', 'examples', 'enum', 'const']) {
    if (spec[key] !== undefined) carried[key] = spec[key]
  }
  return carried
}

export function parameterRoot(parameters) {
  const required = Object.entries(parameters)
    .filter(([, property]) => property.required === true)
    .map(([name]) => name)
  const root = {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(parameters).map(([name, property]) => [name, toJsonSchema(property)]),
    ),
  }
  if (required.length > 0) root.required = required
  return root
}

export function defineJsonTool(spec) {
  return {
    name: spec.name,
    description: spec.description,
    parameters: parameterRoot(spec.parameters),
    output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }] },
    execute: async (args) => spec.execute((args ?? {})),
  }
}
