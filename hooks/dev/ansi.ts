const ANSI = /\u001b\[[0-9;?]*[ -\/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g

export const stripAnsi = (text: string): string => text.replace(ANSI, '')

export const toLines = (text: string): string[] => stripAnsi(text).replace(/\r\n?/g, '\n').split('\n')
