/**
 * The Alibaba edit (Qwen Image 3 Pro) that turns a Character's Reference image into one of their Wardrobes
 * (.scratch/outfit-references/spec.md, "Drawing"): the hand test's prompt, the same person, pose and
 * plain background with only the clothing changed, and nothing of the old outfit kept unless named.
 */
export function wardrobePrompt(words: string): string {
    const clothing = words.trim();
    const sentence = /[.!?…]["'’”)]*$/.test(clothing) ? clothing : `${clothing}.`;
    return [
        'The same person as in the reference image: the same face, hair, build, ears, tail and art style,',
        'the same pose, framing and plain background.',
        `Change only the clothing to: ${sentence} Nothing else from the old outfit stays:`,
        'no gown, cape, gloves, sash, crown, tiara or jewellery unless named here.',
        'A grown adult with adult proportions. No text, no watermark.',
    ].join('\n');
}
