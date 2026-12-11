/**
 * @jest-environment jsdom
 */
import {
  isOnline,
  reportNetworkFailure,
  reportNetworkSuccess,
  resetConnectivityForTests,
  subscribeConnectivity,
} from "../../../../../app/_lib/offline/connectivity";

const INTERVAL = 30_000;

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
}

describe("connectivity: sondeo periódico", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    setHidden(false);
    fetchMock = jest.fn().mockResolvedValue({ status: 200 });
    (global as unknown as { fetch: unknown }).fetch = fetchMock;
    resetConnectivityForTests(true);
  });

  afterEach(() => {
    jest.useRealTimers();
    setHidden(false);
  });

  it("sondea HEAD /favicon.ico sin credenciales y nunca /api/v1", async () => {
    isOnline();
    await jest.advanceTimersByTimeAsync(INTERVAL);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/favicon.ico");
    expect(init).toEqual(
      expect.objectContaining({ method: "HEAD", cache: "no-store", credentials: "omit" })
    );
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/v1"))).toBe(false);
  });

  it.each([404, 500])("una respuesta %i cuenta como en línea", async (status) => {
    resetConnectivityForTests(false);
    fetchMock.mockResolvedValue({ status });
    const listener = jest.fn();
    subscribeConnectivity(listener);

    await jest.advanceTimersByTimeAsync(INTERVAL);

    expect(isOnline()).toBe(true);
    expect(listener).toHaveBeenCalledWith(true);
  });

  it("una excepción de red cuenta como sin conexión y notifica", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const listener = jest.fn();
    subscribeConnectivity(listener);

    await jest.advanceTimersByTimeAsync(INTERVAL);

    expect(isOnline()).toBe(false);
    expect(listener).toHaveBeenCalledWith(false);
  });

  it("no sondea con la pestaña oculta", async () => {
    isOnline();
    setHidden(true);

    await jest.advanceTimersByTimeAsync(INTERVAL * 3);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("al volver a ser visible sondea una vez de inmediato", async () => {
    isOnline();
    setHidden(true);
    await jest.advanceTimersByTimeAsync(INTERVAL);
    expect(fetchMock).not.toHaveBeenCalled();

    setHidden(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await jest.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("omite el sondeo si hubo un éxito de red reciente", async () => {
    isOnline();
    await jest.advanceTimersByTimeAsync(20_000);
    reportNetworkSuccess();

    await jest.advanceTimersByTimeAsync(10_000);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("un fallo de red posterior invalida el éxito reciente y el sondeo corre", async () => {
    isOnline();
    await jest.advanceTimersByTimeAsync(20_000);
    reportNetworkSuccess();
    reportNetworkFailure();

    await jest.advanceTimersByTimeAsync(10_000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sondea de nuevo cuando el éxito reportado ya es viejo", async () => {
    isOnline();
    reportNetworkSuccess();

    await jest.advanceTimersByTimeAsync(INTERVAL * 2);

    expect(fetchMock).toHaveBeenCalled();
  });
});

describe("connectivity: transiciones que disparan el drenado del outbox", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setHidden(false);
    (global as unknown as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({ status: 200 });
    resetConnectivityForTests(false);
  });

  afterEach(() => jest.useRealTimers());

  it("el evento online notifica la transición a en línea", () => {
    const listener = jest.fn();
    subscribeConnectivity(listener);

    window.dispatchEvent(new Event("online"));

    expect(listener).toHaveBeenCalledWith(true);
  });

  it("un éxito de red reportado notifica la transición a en línea", () => {
    const listener = jest.fn();
    subscribeConnectivity(listener);

    reportNetworkSuccess();

    expect(listener).toHaveBeenCalledWith(true);
  });
});
