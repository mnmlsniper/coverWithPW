#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

/**
 * Конвертирует данные из Playwright Trace в формат swagger-coverage
 * С поддержкой конфигурации и различных форматов
 */
class TraceToSwaggerCoverageConverterConfig {
    constructor(configFile = path.resolve(__dirname, 'swagger-coverage-config.json')) {
        this.configFile = configFile;
        this.config = this.loadConfig();
        this.extractedData = [];
    }

    /**
     * Загружает конфигурацию из файла или создает по умолчанию
     */
    loadConfig() {
        const defaultConfig = {
            traceDir: path.resolve(__dirname, '../test-results'),
            outputDir: 'swagger-coverage-output',
            format: 'swagger2', // 'swagger2' | 'openapi3'
            outputFormat: 'json', // 'json' | 'yaml'
            includeExamples: true,
            includeRequestBody: true,
            includeResponseBody: true,
            maxBodySize: 1024 * 1024, // 1MB
            maskSensitiveData: true,
            sensitiveFields: ['password', 'token', 'authorization', 'cookie', 'secret', 'key', 'api-key'],
            excludeHeaders: ['content-length', 'host', 'connection', 'user-agent', 'accept-encoding'],
            requiredHeaders: ['authorization', 'content-type', 'accept']
        };

        if (fs.existsSync(this.configFile)) {
            try {
                const fileConfig = JSON.parse(fs.readFileSync(this.configFile, 'utf8'));
                const merged = { ...defaultConfig, ...fileConfig };
                // Разрешаем traceDir относительно директории конфига, если он относительный
                merged.traceDir = path.isAbsolute(merged.traceDir)
                    ? merged.traceDir
                    : path.resolve(path.dirname(this.configFile), merged.traceDir);
                return merged;
            } catch (error) {
                console.warn(`⚠️ Ошибка загрузки конфигурации: ${error.message}`);
                console.log('📝 Используется конфигурация по умолчанию');
            }
        } else {
            // Создаем файл конфигурации по умолчанию
            fs.writeFileSync(this.configFile, JSON.stringify(defaultConfig, null, 2));
            console.log(`📝 Создан файл конфигурации: ${this.configFile}`);
        }

        return defaultConfig;
    }

    /**
     * Извлекает данные из trace файлов
     */
    extractTraceData() {
        console.log('🔍 Поиск trace файлов...');
        const traceFiles = this.findTraceFiles();
        
        if (traceFiles.length === 0) {
            console.log('❌ Trace файлы не найдены');
            return;
        }

        console.log(`📁 Найдено trace файлов: ${traceFiles.length}`);
        
        for (const traceFile of traceFiles) {
            this.extractFromTraceFile(traceFile);
        }
    }

    findTraceFiles() {
        const traceFiles = [];
        
        const findInDir = (dir) => {
            if (!fs.existsSync(dir)) return;
            
            const items = fs.readdirSync(dir, { withFileTypes: true });
            
            for (const item of items) {
                const fullPath = path.join(dir, item.name);
                
                if (item.isDirectory()) {
                    findInDir(fullPath);
                } else if (item.isFile() && item.name === 'trace.zip') {
                    traceFiles.push(fullPath);
                }
            }
        };
        
        findInDir(this.config.traceDir);
        return traceFiles;
    }

    extractFromTraceFile(traceFile) {
        console.log(`📁 Извлекаем данные из: ${path.basename(traceFile)}`);
        
        try {
            const tempDir = path.join(__dirname, 'temp-trace');
            if (fs.existsSync(tempDir)) {
                fs.rmSync(tempDir, { recursive: true });
            }
            fs.mkdirSync(tempDir, { recursive: true });
            
            execSync(`unzip -q "${traceFile}" -d "${tempDir}"`);
            
            const networkFiles = this.findNetworkFiles(tempDir);
            
            for (const networkFile of networkFiles) {
                const data = this.parseNetworkFile(networkFile);
                if (data) {
                    if (Array.isArray(data)) {
                        this.extractedData.push(...data);
                    } else {
                        this.extractedData.push(data);
                    }
                }
            }
            
            fs.rmSync(tempDir, { recursive: true });
            
        } catch (error) {
            console.error(`❌ Ошибка при извлечении из ${traceFile}:`, error.message);
        }
    }

    findNetworkFiles(dir) {
        const networkFiles = [];
        
        const findInDir = (currentDir) => {
            const items = fs.readdirSync(currentDir, { withFileTypes: true });
            
            for (const item of items) {
                const fullPath = path.join(currentDir, item.name);
                
                if (item.isDirectory()) {
                    findInDir(fullPath);
                } else if (item.isFile() && item.name.includes('network')) {
                    networkFiles.push(fullPath);
                }
            }
        };
        
        findInDir(dir);
        return networkFiles;
    }

    parseNetworkFile(networkFile) {
        const results = [];
        
        try {
            const content = fs.readFileSync(networkFile, 'utf8');
            const lines = content.split('\n').filter(line => line.trim());
            
            
            for (const line of lines) {
                try {
                    const data = JSON.parse(line);
                    
                    
                    if (data.type === 'resource-snapshot' && data.snapshot) {
                        const snapshot = data.snapshot;
                        
                        // Пропускаем статические ресурсы
                        if (this.isStaticResource(snapshot.request?.url)) {
                            continue;
                        }
                        
                        results.push({
                            timestamp: snapshot.startedDateTime,
                            duration: snapshot.time,
                            request: {
                                method: snapshot.request?.method,
                                url: snapshot.request?.url,
                                headers: this.parseHeaders(snapshot.request?.headers),
                                body: snapshot.request?.postData?.text,
                                cookies: snapshot.request?.cookies || []
                            },
                            response: {
                                status: snapshot.response?.status,
                                statusText: snapshot.response?.statusText,
                                headers: this.parseHeaders(snapshot.response?.headers),
                                body: snapshot.response?.content?.text,
                                cookies: snapshot.response?.cookies || []
                            }
                        });
                    }
                } catch (parseError) {
                    // Игнорируем ошибки парсинга отдельных строк
                }
            }
            
        } catch (error) {
            console.error(`❌ Ошибка при чтении файла: ${error.message}`);
        }
        
        return results.length > 0 ? results : null;
    }

    parseHeaders(headers) {
        if (!headers || !Array.isArray(headers)) {
            return {};
        }
        
        const result = {};
        for (const header of headers) {
            if (header.name && header.value) {
                result[header.name] = header.value;
            }
        }
        return result;
    }

    /**
     * Проверяет, является ли запрос статическим ресурсом
     */
    isStaticResource(url) {
        const staticExtensions = [
            '.css', '.js', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.woff', '.woff2', '.ttf', '.eot',
            '.mp4', '.mp3', '.wav', '.pdf', '.zip', '.tar', '.gz', '.xml', '.txt', '.html', '.htm'
        ];
        
        const staticPaths = [
            '/assets/', '/static/', '/public/', '/css/', '/js/', '/images/', '/fonts/', '/media/',
            '/ionicons-', '/main.css', '/favicon.ico'
        ];
        
        // Статические пути, которые нужно полностью исключить
        const excludedPaths = [
            '/',  // Корневой путь (главная страница)
            '/index.html',
            '/index.htm'
        ];
        
        try {
            const urlObj = new URL(url);
            const pathname = urlObj.pathname.toLowerCase();
            
            // Проверяем исключенные пути
            for (const excludedPath of excludedPaths) {
                if (pathname === excludedPath) {
                    return true;
                }
            }
            
            // Проверяем расширения файлов
            for (const ext of staticExtensions) {
                if (pathname.endsWith(ext)) {
                    return true;
                }
            }
            
            // Проверяем статические пути
            for (const staticPath of staticPaths) {
                if (pathname.includes(staticPath)) {
                    return true;
                }
            }
            
            return false;
        } catch {
            return false;
        }
    }

    /**
     * Нормализует путь согласно спецификации
     */
    normalizePath(path) {
        try {
            let normalizedPath = path
                .replace(/^\/+/, '')           // Убираем ведущие слэши
                .replace(/\/+$/, '')           // Убираем trailing слэши
                .replace(/\/+/g, '/');         // Убираем двойные слэши
            
            // Убираем API префиксы для совместимости с OpenAPI спецификациями
            if (normalizedPath.startsWith('api/v3/')) {
                normalizedPath = normalizedPath.replace('api/v3/', '');
            } else if (normalizedPath.startsWith('api/')) {
                normalizedPath = normalizedPath.replace('api/', '');
            }
            
            return normalizedPath;
        } catch {
            return 'unknown-path';
        }
    }

    /**
     * Извлекает хост из URL
     */
    extractHost(url) {
        try {
            const urlObj = new URL(url);
            return urlObj.hostname;
        } catch {
            return 'unknown-host';
        }
    }

    /**
     * Генерирует случайный ID согласно спецификации
     */
    generateRandomId() {
        const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
        let result = '';
        for (let i = 0; i < 5; i++) {
            result += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return result;
    }

    /**
     * Маскирует чувствительные данные
     */
    maskSensitiveData(data) {
        if (!this.config.maskSensitiveData) return data;
        
        const maskValue = (value) => {
            if (typeof value === 'string' && value.length > 4) {
                return value.substring(0, 2) + '*'.repeat(value.length - 4) + value.substring(value.length - 2);
            }
            return '***';
        };

        const maskObject = (obj) => {
            if (typeof obj !== 'object' || obj === null) return obj;
            
            const masked = Array.isArray(obj) ? [] : {};
            
            for (const [key, value] of Object.entries(obj)) {
                const lowerKey = key.toLowerCase();
                const isSensitive = this.config.sensitiveFields.some(field => 
                    lowerKey.includes(field.toLowerCase())
                );
                
                if (isSensitive) {
                    masked[key] = maskValue(value);
                } else if (typeof value === 'object' && value !== null) {
                    masked[key] = maskObject(value);
                } else {
                    masked[key] = value;
                }
            }
            
            return masked;
        };

        return maskObject(data);
    }

    /**
     * Создает запись в выбранном формате
     */
    createRecord(requestData) {
        if (this.config.format === 'openapi3') {
            return this.createOpenAPI3Record(requestData);
        } else {
            return this.createSwagger2Record(requestData);
        }
    }

    /**
     * Создает запись в формате Swagger 2.0
     */
    createSwagger2Record(requestData) {
        const urlObj = new URL(requestData.request.url);
        const host = urlObj.host; // localhost:1111
        const path = urlObj.pathname; // /api/v1/users/create
        const normalizedPath = this.normalizePath(path);
        const randomId = this.generateRandomId();
        
        const scheme = urlObj.protocol.replace(':', ''); // http или https
        const consumes = this.extractConsumes(requestData.request.headers);
        const produces = this.extractProduces(requestData.response.headers);
        
        const record = {
            swagger: "2.0",
            host: host,
            schemes: [scheme],
            consumes: consumes,
            produces: produces,
            paths: {
                [`/${normalizedPath}`]: {  // Используем нормализованный путь
                    [requestData.request.method.toLowerCase()]: {
                        parameters: this.extractSwagger2Parameters(requestData),
                        responses: this.extractSwagger2Responses(requestData)
                    }
                }
            }
        };

        return { host, normalizedPath, randomId, record };
    }

    /**
     * Создает запись в формате OpenAPI 3.0
     */
    createOpenAPI3Record(requestData) {
        const urlObj = new URL(requestData.request.url);
        const host = urlObj.host; // localhost:1111
        const path = urlObj.pathname; // /api/v1/users/create
        const normalizedPath = this.normalizePath(path);
        const randomId = this.generateRandomId();
        
        const baseUrl = `${urlObj.protocol}//${urlObj.host}`; // http://localhost:1111
        
        const record = {
            openapi: "3.0.4",
            info: {
                title: "Recorded Request",
                version: "1.0.0"
            },
            servers: [
                { url: baseUrl }  // Base URL в servers
            ],
            paths: {
                [`/${normalizedPath}`]: {  // Используем нормализованный путь
                    [requestData.request.method.toLowerCase()]: {
                        parameters: this.extractOpenAPI3Parameters(requestData),
                        requestBody: this.extractOpenAPI3RequestBody(requestData),
                        responses: this.extractOpenAPI3Responses(requestData)
                    }
                }
            }
        };

        return { host, normalizedPath, randomId, record };
    }

    // Остальные методы аналогичны предыдущей версии...
    extractConsumes(headers) {
        const contentType = headers['content-type'] || headers['Content-Type'];
        if (contentType) {
            return [contentType.split(';')[0].trim()];
        }
        return ['application/json'];
    }

    extractProduces(headers) {
        const contentType = headers['content-type'] || headers['Content-Type'];
        if (contentType) {
            return [contentType.split(';')[0].trim()];
        }
        return ['application/json'];
    }

    extractSwagger2Parameters(requestData) {
        const parameters = [];
        
        for (const [name, value] of Object.entries(requestData.request.headers)) {
            if (this.shouldIncludeHeader(name)) {
                parameters.push({
                    name: name,
                    in: "header",
                    required: this.isRequiredHeader(name),
                    type: "string",
                    "x-example": this.maskSensitiveData(value)
                });
            }
        }

        if (requestData.request.body && this.config.includeRequestBody) {
            try {
                const bodyData = JSON.parse(requestData.request.body);
                parameters.push({
                    name: "body",
                    in: "body",
                    required: true,
                    schema: {
                        type: "object",
                        properties: this.inferSchemaFromObject(bodyData)
                    },
                    "x-example": this.maskSensitiveData(bodyData)
                });
            } catch {
                parameters.push({
                    name: "body",
                    in: "body",
                    required: true,
                    type: "string",
                    "x-example": this.maskSensitiveData(requestData.request.body)
                });
            }
        }

        return parameters;
    }

    extractSwagger2Responses(requestData) {
        const responses = {};
        
        responses[requestData.response.status.toString()] = {
            description: requestData.response.statusText || "OK"
        };

        if (this.config.includeResponseBody && requestData.response.body) {
            try {
                const responseData = JSON.parse(requestData.response.body);
                responses[requestData.response.status.toString()].schema = {
                    type: "object",
                    properties: this.inferSchemaFromObject(responseData)
                };
            } catch {
                responses[requestData.response.status.toString()].schema = {
                    type: "string"
                };
            }
        }

        return responses;
    }

    extractOpenAPI3Parameters(requestData) {
        const parameters = [];
        
        for (const [name, value] of Object.entries(requestData.request.headers)) {
            if (this.shouldIncludeHeader(name)) {
                parameters.push({
                    name: name,
                    in: "header",
                    required: this.isRequiredHeader(name),
                    schema: {
                        type: "string"
                    },
                    example: this.maskSensitiveData(value)
                });
            }
        }

        return parameters;
    }

    extractOpenAPI3RequestBody(requestData) {
        if (!requestData.request.body || !this.config.includeRequestBody) {
            return undefined;
        }

        try {
            const bodyData = JSON.parse(requestData.request.body);
            return {
                content: {
                    "application/json": {
                        schema: {
                            type: "object",
                            properties: this.inferSchemaFromObject(bodyData)
                        },
                        example: this.maskSensitiveData(bodyData)
                    }
                },
                required: true
            };
        } catch {
            return {
                content: {
                    "text/plain": {
                        schema: {
                            type: "string"
                        },
                        example: this.maskSensitiveData(requestData.request.body)
                    }
                },
                required: true
            };
        }
    }

    extractOpenAPI3Responses(requestData) {
        const responses = {};
        const contentType = this.extractProduces(requestData.response.headers)[0];
        
        responses[requestData.response.status.toString()] = {
            description: requestData.response.statusText || "OK",
            content: {
                [contentType]: {
                    schema: this.config.includeResponseBody && requestData.response.body ? 
                        this.inferResponseSchema(requestData.response.body) : 
                        { type: "string" }
                }
            }
        };

        return responses;
    }

    shouldIncludeHeader(headerName) {
        const lowerName = headerName.toLowerCase();
        return !this.config.excludeHeaders.includes(lowerName);
    }

    isRequiredHeader(headerName) {
        const lowerName = headerName.toLowerCase();
        return this.config.requiredHeaders.includes(lowerName);
    }

    inferSchemaFromObject(obj) {
        const schema = {};
        
        for (const [key, value] of Object.entries(obj)) {
            if (typeof value === 'string') {
                schema[key] = { type: 'string', example: value };
            } else if (typeof value === 'number') {
                schema[key] = { type: 'number', example: value };
            } else if (typeof value === 'boolean') {
                schema[key] = { type: 'boolean', example: value };
            } else if (Array.isArray(value)) {
                schema[key] = { type: 'array', example: value };
            } else if (typeof value === 'object' && value !== null) {
                schema[key] = { type: 'object', properties: this.inferSchemaFromObject(value) };
            }
        }
        
        return schema;
    }

    inferResponseSchema(responseBody) {
        try {
            const data = JSON.parse(responseBody);
            return {
                type: "object",
                properties: this.inferSchemaFromObject(data)
            };
        } catch {
            return { type: "string" };
        }
    }

    /**
     * Сохраняет записи в формате swagger-coverage
     */
    saveSwaggerCoverageRecords() {
        if (this.extractedData.length === 0) {
            console.log('❌ Нет данных для сохранения');
            return;
        }

        if (fs.existsSync(this.config.outputDir)) {
            fs.rmSync(this.config.outputDir, { recursive: true });
        }
        fs.mkdirSync(this.config.outputDir, { recursive: true });

        let savedCount = 0;

        for (const requestData of this.extractedData) {
            const { host, normalizedPath, randomId, record } = this.createRecord(requestData);
            
            const hostDir = path.join(this.config.outputDir, host);
            if (!fs.existsSync(hostDir)) {
                fs.mkdirSync(hostDir, { recursive: true });
            }
            
            const extension = this.config.outputFormat;
            const filename = `${requestData.request.method.toUpperCase()}_${normalizedPath}_${randomId}.${extension}`;
            const filepath = path.join(hostDir, filename);
            
            // Создаем поддиректории для вложенных путей
            const fileDir = path.dirname(filepath);
            if (!fs.existsSync(fileDir)) {
                fs.mkdirSync(fileDir, { recursive: true });
            }
            
            const content = this.config.outputFormat === 'json' ? 
                JSON.stringify(record, null, 2) : 
                this.convertToYaml(record);
            
            fs.writeFileSync(filepath, content);
            savedCount++;
        }

        console.log(`\n💾 Сохранено записей swagger-coverage: ${savedCount}`);
        console.log(`📁 Директория: ${this.config.outputDir}`);
        console.log(`📋 Формат: ${this.config.format.toUpperCase()}`);
        console.log(`📄 Расширение: ${this.config.outputFormat}`);
    }

    convertToYaml(obj) {
        return JSON.stringify(obj, null, 2).replace(/"/g, '').replace(/:/g, ': ');
    }

    /**
     * Основной метод конвертации
     */
    convert() {
        console.log('🔄 Конвертация Playwright Trace в формат swagger-coverage...');
        console.log(`📋 Формат: ${this.config.format.toUpperCase()}`);
        console.log(`📄 Расширение: ${this.config.outputFormat}`);
        console.log(`🔒 Маскировка данных: ${this.config.maskSensitiveData ? 'Включена' : 'Отключена'}`);
        
        this.extractTraceData();
        
        if (this.extractedData.length === 0) {
            console.log('❌ Не найдено данных для конвертации');
            return;
        }

        console.log(`📊 Найдено запросов: ${this.extractedData.length}`);
        
        
        this.saveSwaggerCoverageRecords();
        
        console.log('✅ Конвертация завершена!');
    }
}

// Запуск конвертации
if (require.main === module) {
    const configArg = process.argv[2];
    const configPath = configArg
        ? path.isAbsolute(configArg) ? configArg : path.resolve(process.cwd(), configArg)
        : path.resolve(__dirname, 'swagger-coverage-config.json');
    const converter = new TraceToSwaggerCoverageConverterConfig(configPath);
    converter.convert();
}

module.exports = TraceToSwaggerCoverageConverterConfig;
