import { forward } from "../_proxy";
export const onRequest = ({ request }: { request: Request }) => forward(request);
