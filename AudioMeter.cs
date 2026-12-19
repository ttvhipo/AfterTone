using NAudio.CoreAudioApi;
using NAudio.Dsp;
using NAudio.Wave;

namespace Aftertone;

// Keep only a short analysis window. The stage receives two normalized levels and a 64-band spectrum.
internal sealed class AudioMeter : IDisposable
{
    private WasapiLoopbackCapture? capture;
    private long nextCheck;
    private string? deviceId;
    private volatile bool stopped;
    private readonly float[] samples = new float[2048];
    private readonly Complex[] spectrum = new Complex[2048];
    private int count;
    private double[]? latestBands;
    private double bassAverage, snapAverage;
    private readonly object gate = new();
    private double bassPeak, snapPeak;

    public bool UpdateDevice(bool enabled)
    {
        if (!enabled)
        {
            if (capture != null) Dispose();
            nextCheck = 0;
            return false;
        }
        if (Environment.TickCount64 < nextCheck) return capture != null && !stopped;
        nextCheck = Environment.TickCount64 + 3000;
        try
        {
            using var devices = new MMDeviceEnumerator();
            using var device = devices.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            if (capture != null && !stopped && device.ID == deviceId) return true;
            Dispose();
            deviceId = device.ID;
            var input = new WasapiLoopbackCapture(device);
            capture = input;
            input.WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(input.WaveFormat.SampleRate, 2);
            input.DataAvailable += Analyze;
            input.RecordingStopped += (_, _) => { if (capture == input) stopped = true; };
            stopped = false;
            input.StartRecording();
            return true;
        }
        catch (Exception)
        {
            // Endpoints can disappear while headphones are being switched.
            Dispose();
            return false;
        }
    }

    private void Analyze(object? sender, WaveInEventArgs packet)
    {
        if (sender is not WasapiLoopbackCapture input || input != capture) return;
        int rate = input.WaveFormat.SampleRate;
        for (int i = 0; i + 7 < packet.BytesRecorded; i += 8)
        {
            samples[count++] = (BitConverter.ToSingle(packet.Buffer, i) + BitConverter.ToSingle(packet.Buffer, i + 4)) * .5f;
            if (count < samples.Length) continue;
            for (int j = 0; j < count; j++)
            {
                spectrum[j].X = samples[j] * (float)FastFourierTransform.HannWindow(j, count);
                spectrum[j].Y = 0;
            }
            FastFourierTransform.FFT(true, 11, spectrum);
            double low = 0, high = 0;
            var bands = new double[64];
            for (int bin = 1; bin < count / 2; bin++)
            {
                double hz = bin * (double)rate / count;
                var point = spectrum[bin];
                double energy = point.X * point.X + point.Y * point.Y;
                // Map 0–125 Hz to the first five bins and 200–1000 Hz to the vocal range.
                int band = hz < 500 ? (int)(hz / 25) : 20 + (int)(10 * Math.Log2(hz / 500));
                if (band < bands.Length) bands[band] += energy;
                if (hz is >= 18 and <= 125) low += energy;
                if (hz is >= 1400 and <= 8000) high += energy;
            }
            for (int k = 0; k < bands.Length; k++) bands[k] = Math.Sqrt(bands[k]);
            low = Math.Sqrt(low);
            high = Math.Sqrt(high);
            bassAverage += .025 * (low - bassAverage);
            snapAverage += .055 * (high - snapAverage);
            lock (gate)
            {
                latestBands = bands;
                bassPeak = Math.Max(bassPeak, Math.Clamp((low - .0003) / (.006 + 1.65 * bassAverage), 0, 1));
                snapPeak = Math.Max(snapPeak, Math.Clamp((high - 1.55 * snapAverage - .00025) / (.003 + 2 * snapAverage), 0, 1));
            }
            count /= 2;
            Array.Copy(samples, count, samples, 0, count);
        }
    }

    public (double Bass, double Snap, double[]? Bands) Read()
    {
        lock (gate)
        {
            var levels = (bassPeak, snapPeak, latestBands);
            latestBands = null;
            bassPeak = snapPeak = 0;
            return levels;
        }
    }

    public void Dispose()
    {
        var old = capture;
        capture = null;
        if (old == null) return;
        old.DataAvailable -= Analyze;
        old.Dispose();
        count = 0;
        bassAverage = snapAverage = 0;
        Read();
    }
}
