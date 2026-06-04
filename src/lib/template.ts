export function replaceVariables(
  text: string,
  variables: Record<string, string>
) {
  let result = text;

  Object.entries(variables).forEach(([key, value]) => {
    result = result.split(`{{${key}}}`).join(value);
  });

  return result;
}