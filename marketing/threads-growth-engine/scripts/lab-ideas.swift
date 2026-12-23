// Local, optional, no network API, credentials, post text or customer input.
import Foundation
import FoundationModels

@Generable
struct Concept: Codable {
    @Guide(description: "One original English caption with a dry punchline, 40 to 160 characters")
    let joke: String
    @Guide(description: "An original practical photography tip for the same situation, 40 to 160 characters")
    let tip: String
    @Guide(description: "Two short lines for a funny photo diary, plain English letters and spaces, each under 22 characters. Separate the lines with |")
    let lettering: String
}

let model = SystemLanguageModel.default
guard case .available = model.availability else {
    FileHandle.standardError.write(Data("Local Apple model unavailable: \(model.availability). No remote fallback.\n".utf8))
    exit(2)
}
let session = LanguageModelSession(model: model, instructions: """
You edit a funny, understated American photo diary. Write original fictional situations without personal stories, ads, links, product claims, brands, hashtags, inspirational language, trauma or politics. Use a specific everyday object and a surprising observation. The image is a two-line internet meme. No engagement bait.
""")
let prompt = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
let response = try await session.respond(to: prompt, generating: Concept.self)
FileHandle.standardOutput.write(try JSONEncoder().encode(response.content))
