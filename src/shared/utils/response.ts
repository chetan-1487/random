import type { Response } from "express";
interface SuccessResponseOptions<T = unknown> {
  res: Response;
  statusCode: number;
  data?: T;
  message?: string;
  customCode?: string;
}
interface FailureResponseOptions {
  res: Response;
  statusCode: number;
  message: string;
  error?: any;
  customCode?: string;
}
interface BaseResponse<T = unknown> {
  statusCode: number;
  success: boolean;
  data?: T;
  message?: string;
  customCode?: string;
  error?: any;
}
const sendResponse = <T>({
  res,
  statusCode,
  success,
  data,
  message,
  customCode,
  error,
}: BaseResponse<T> & { res: Response }): void => {
  const response: BaseResponse<T> = {
    statusCode,
    success,
    ...(data !== undefined ? { data } : {}),
    ...(message ? { message } : {}),
    ...(customCode ? { customCode } : {}),
    ...(error ? { error } : {}),
  };
  res.status(statusCode).send(response);
};
export const sendSuccessResponse = <T>({
  res,
  statusCode,
  data,
  message,
  customCode,
}: SuccessResponseOptions<T>) =>
  sendResponse({ res, statusCode, success: true, data, message, customCode });
export const sendFailureResponse = ({
  res,
  statusCode,
  message,
  error,
  customCode,
}: FailureResponseOptions) =>
  sendResponse({
    res,
    statusCode,
    success: false,
    message,
    error: error || new Error(message),
    customCode,
  });
