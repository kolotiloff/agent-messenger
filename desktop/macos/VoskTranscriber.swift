import AVFoundation

// Kotel passes an already normalized mono 16 kHz WAV and a verified local model.
@main
struct VoskTranscriber {
    private struct Result: Decodable {
        let text: String
    }

    private enum Failure: Error {
        case audio, model, recognizer, result
    }

    static func main() {
        let arguments = CommandLine.arguments
        guard arguments.count == 4 else { exit(EXIT_FAILURE) }
        do {
            let transcript = try transcribe(modelPath: arguments[1], wavePath: arguments[2])
            try transcript.write(to: URL(fileURLWithPath: arguments[3]), atomically: true, encoding: .utf8)
        } catch {
            exit(EXIT_FAILURE)
        }
    }

    private static func transcribe(modelPath: String, wavePath: String) throws -> String {
        let audio = try AVAudioFile(forReading: URL(fileURLWithPath: wavePath),
                                    commonFormat: .pcmFormatInt16, interleaved: true)
        let format = audio.processingFormat
        guard format.sampleRate == 16_000, format.channelCount == 1,
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4_000),
              let samples = buffer.int16ChannelData?[0] else { throw Failure.audio }
        vosk_set_log_level(-1)
        guard let model = vosk_model_new(modelPath) else { throw Failure.model }
        defer { vosk_model_free(model) }
        guard let recognizer = vosk_recognizer_new(model, Float(format.sampleRate)) else { throw Failure.recognizer }
        defer { vosk_recognizer_free(recognizer) }

        var segments: [String] = []
        while audio.framePosition < audio.length {
            try audio.read(into: buffer)
            guard buffer.frameLength > 0 else { throw Failure.audio }
            switch vosk_recognizer_accept_waveform_s(recognizer, samples, Int32(buffer.frameLength)) {
            case 0: break
            case 1: segments.append(try resultText(vosk_recognizer_result(recognizer)))
            default: throw Failure.recognizer
            }
        }
        segments.append(try resultText(vosk_recognizer_final_result(recognizer)))
        return segments.filter { !$0.isEmpty }.joined(separator: " ")
    }

    private static func resultText(_ json: UnsafePointer<CChar>?) throws -> String {
        guard let json else { throw Failure.result }
        return try JSONDecoder().decode(Result.self, from: Data(String(cString: json).utf8)).text
    }
}
