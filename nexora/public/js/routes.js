export const routes = [];
/** roles: undefined = public, [] = any signed-in user */
export const page = (pattern, view, roles) => routes.push({ pattern, view, roles });
